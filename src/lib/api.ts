// Typed client for the Worker API (same origin, under /api). Every call has a
// timeout and turns failures into ApiError with a message that is safe to show.

import type { ApiError as ApiErrorBody, CarSpot, PushConfigResponse } from '../../shared/types';

export class ApiError extends Error {
  /** HTTP status, or 0 for network failures and timeouts. */
  readonly status: number;
  /** Machine-readable code from the server (e.g. "validation_failed"), or "network" / "timeout". */
  readonly code: string;
  readonly details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function isAbortError(err: unknown): boolean {
  return err instanceof DOMException && err.name === 'AbortError';
}

/** Normalize anything thrown into an ApiError (keeps AbortErrors out: check isAbortError first). */
export function toApiError(err: unknown): ApiError {
  if (err instanceof ApiError) return err;
  if (err instanceof Error) return new ApiError(0, 'client_error', err.message || 'Something went wrong.');
  return new ApiError(0, 'client_error', 'Something went wrong.');
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
  body?: unknown;
  signal?: AbortSignal;
  timeoutMs?: number;
}

/** Combine a caller's signal with a timeout. AbortSignal.any is too new for older iOS. */
function timeoutSignal(outer: AbortSignal | undefined, ms: number) {
  const ctrl = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    ctrl.abort();
  }, ms);
  const onAbort = () => ctrl.abort();
  if (outer) {
    if (outer.aborted) ctrl.abort();
    else outer.addEventListener('abort', onAbort, { once: true });
  }
  return {
    signal: ctrl.signal,
    timedOut: () => timedOut,
    done: () => {
      clearTimeout(timer);
      outer?.removeEventListener('abort', onAbort);
    },
  };
}

async function send(path: string, opts: RequestOptions, accept: string): Promise<Response> {
  const { method = 'GET', body, signal, timeoutMs = 15_000 } = opts;
  const headers: Record<string, string> = { Accept: accept };
  if (body !== undefined) headers['Content-Type'] = 'application/json';

  const t = timeoutSignal(signal, timeoutMs);
  try {
    const res = await fetch(`/api${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: t.signal,
      cache: 'no-store',
    });
    if (!res.ok) throw await errorFrom(res);
    return res;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    if (t.timedOut()) throw new ApiError(0, 'timeout', 'The server took too long to respond.');
    if (signal?.aborted || isAbortError(err)) throw err;
    throw new ApiError(0, 'network', "Can't reach the server. Check your connection.");
  } finally {
    t.done();
  }
}

async function errorFrom(res: Response): Promise<ApiError> {
  let body: Partial<ApiErrorBody> | null;
  try {
    body = (await res.json()) as Partial<ApiErrorBody>;
  } catch {
    body = null;
  }
  const code = typeof body?.error === 'string' ? body.error : `http_${res.status}`;
  const message =
    typeof body?.message === 'string' && body.message
      ? body.message
      : res.status >= 500
        ? 'The server had a problem. Try again.'
        : `Request failed (${res.status}).`;
  return new ApiError(res.status, code, message, body?.details);
}

async function json<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  const res = await send(path, opts, 'application/json');
  if (res.status === 204) return undefined as T;
  try {
    return (await res.json()) as T;
  } catch {
    throw new ApiError(res.status, 'bad_response', 'The server sent an unexpected response.');
  }
}

export const getPushConfig = (signal?: AbortSignal) => json<PushConfigResponse>('/push/config', { signal });

// ---- Where's my car -------------------------------------------------------

export const getSpot = (signal?: AbortSignal) => json<CarSpot | null>('/spot', { signal });

export const saveSpot = (spot: Pick<CarSpot, 'lat' | 'lng' | 'note' | 'moveBy'> & { faceId?: string | null }) =>
  json<CarSpot>('/spot', { method: 'PUT', body: spot });

export const clearSpot = () => json<{ ok: boolean }>('/spot', { method: 'DELETE' });

export const carAlertsOn = (sub: PushSubscriptionJSON) => json<{ ok: boolean }>('/spot/alerts', { method: 'POST', body: sub });

export const carAlertsOff = (endpoint: string) => json<{ ok: boolean }>('/spot/alerts', { method: 'DELETE', body: { endpoint } });
