// API basics: health, push config, error bodies. The car spot routes are in car.test.ts.

import { describe, expect, it } from 'vitest';
import type { ApiError, HealthResponse } from '../shared/types';
import { createApp } from '../worker/index';
import { createHarness } from './helpers/harness';

const json = async <T>(res: Response) => (await res.json()) as T;

describe('health', () => {
  it('reports KV and notification setup, with security headers', async () => {
    const h = createHarness();
    const res = await h.call('/api/health');
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff');
    const body = await json<HealthResponse>(res);
    expect(body.ok).toBe(true);
    expect(body.checks.kv).toEqual({ ok: true });
    expect(body.checks.push?.ok).toBe(false);
    expect(body.checks.discord?.ok).toBe(false);
    expect(Object.keys(body.checks).sort()).toEqual(['discord', 'kv', 'push']);
  });

  it('says push is ready once the VAPID keys are set', async () => {
    const h = createHarness({ VAPID_PUBLIC_KEY: 'pub', VAPID_PRIVATE_KEY: 'priv', VAPID_SUBJECT: 'https://example.test' });
    expect((await json<HealthResponse>(await h.call('/api/health'))).checks.push).toEqual({ ok: true });
  });

  it('is unhealthy (503) when KV fails, without leaking the error source', async () => {
    const h = createHarness();
    const broken = { get: () => Promise.reject(new Error('KV exploded')) } as unknown as KVNamespace;
    const res = await createApp().request('/api/health', {}, { ...h.env, PARKING_KV: broken }, h.ctx);
    expect(res.status).toBe(503);
    const body = await json<HealthResponse>(res);
    expect(body.ok).toBe(false);
    expect(body.checks.kv?.ok).toBe(false);
  });
});

describe('push config', () => {
  it('reports whether notifications can be set up', async () => {
    expect(await (await createHarness().call('/api/push/config')).json()).toEqual({ enabled: false, publicKey: null });
    const h = createHarness({ VAPID_PUBLIC_KEY: 'pub', VAPID_PRIVATE_KEY: 'priv', VAPID_SUBJECT: 'https://example.test' });
    expect(await (await h.call('/api/push/config')).json()).toEqual({ enabled: true, publicKey: 'pub' });
  });
});

describe('errors', () => {
  it('returns ApiError JSON for unknown API routes, including the removed camera API', async () => {
    const h = createHarness();
    for (const path of ['/api/nope', '/api/cameras', '/api/parking/current', '/api/settings']) {
      const res = await h.call(path);
      expect(res.status).toBe(404);
      expect((await json<ApiError>(res)).error).toBe('not_found');
    }
  });

  it('hides internal errors behind a generic 500', async () => {
    const h = createHarness();
    const broken = { get: () => Promise.reject(new Error('KV exploded at secret.ts:12')) } as unknown as KVNamespace;
    const res = await createApp().request('/api/spot', {}, { ...h.env, PARKING_KV: broken }, h.ctx);
    expect(res.status).toBe(500);
    const text = await res.text();
    expect(JSON.parse(text)).toMatchObject({ error: 'internal_error' });
    expect(text).not.toContain('secret.ts');
  });

  it('rejects malformed JSON bodies', async () => {
    const res = await createHarness().call('/api/spot', { method: 'PUT', body: '{oops', headers: { 'Content-Type': 'application/json' } });
    expect(res.status).toBe(400);
    expect((await json<ApiError>(res)).error).toBe('invalid_json');
  });
});
