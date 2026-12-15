// Minimal Cloudflare Workers globals for the Node test project.
//
// Tests import worker/ code, so tsconfig.node.json (Node + DOM libs) type-checks
// it too. The full generated worker-configuration.d.ts cannot be loaded there
// (it redeclares Request, Response, fetch, ... and clashes with the DOM lib),
// so this file declares only the Workers-specific names the worker code uses.
// The Worker itself is still checked against the real types by
// tsconfig.worker.json.

interface Fetcher {
  fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
}

interface ExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException(): void;
  readonly props: unknown;
}

interface ScheduledController {
  readonly scheduledTime: number;
  readonly cron: string;
  noRetry(): void;
}

interface ExportedHandler<Env = unknown> {
  fetch?: (request: Request, env: Env, ctx: ExecutionContext) => Response | Promise<Response>;
  scheduled?: (controller: ScheduledController, env: Env, ctx: ExecutionContext) => void | Promise<void>;
}

declare abstract class KVNamespace {
  get<T = unknown>(key: string, type: 'json'): Promise<T | null>;
  get(key: string, type?: 'text'): Promise<string | null>;
  put(key: string, value: string): Promise<void>;
  delete(key: string): Promise<void>;
}
