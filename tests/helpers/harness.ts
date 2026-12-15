// Shared setup for API tests: the real Hono app over an in-memory KV, with an
// execution context. Nothing touches the network.

import type { Env } from '../../worker/env';
import { createApp } from '../../worker/index';
import { memoryKv } from './kv';

export interface Harness {
  env: Env;
  kv: ReturnType<typeof memoryKv>;
  /** Calls the app; `json` sends a JSON body. */
  call(path: string, init?: RequestInit & { json?: unknown }): Promise<Response>;
  ctx: { waitUntil(p: Promise<unknown>): void; passThroughOnException(): void; props: Record<string, never> };
}

export function createHarness(overrides: Partial<Env> = {}): Harness {
  const kv = memoryKv();
  const env: Env = { PARKING_KV: kv, ...overrides };
  const ctx = { waitUntil: () => {}, passThroughOnException: () => {}, props: {} };
  const app = createApp();

  return {
    env,
    kv,
    ctx,
    async call(path, init = {}) {
      const { json, ...rest } = init;
      const headers = new Headers(rest.headers);
      let body = rest.body;
      if (json !== undefined) {
        headers.set('Content-Type', 'application/json');
        body = JSON.stringify(json);
      }
      return app.request(path, { ...rest, headers, body }, env, ctx);
    },
  };
}
