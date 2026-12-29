// API basics: health, push config, error bodies. The cars' routes are in car.test.ts.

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

describe('finding a phone\'s car (an app installed from the plain address)', () => {
  const [MINE, HIS] = ['mine-aaaaaaaaaaaaaaaaa', 'his--bbbbbbbbbbbbbbbbb'];
  const phone = (name: string) => `https://web.push.apple.com/${name}`;
  const seeded = () => {
    const h = createHarness();
    h.kv.data.set('cars', JSON.stringify([{ key: MINE }, { key: HIS }]));
    h.kv.data.set(`alerts:${MINE}`, JSON.stringify({ origin: null, subs: [{ endpoint: phone('mine'), p256dh: 'p', auth: 'a' }] }));
    h.kv.data.set(`alerts:${HIS}`, JSON.stringify({ origin: null, subs: [{ endpoint: phone('his'), p256dh: 'p', auth: 'a' }] }));
    return h;
  };
  const find = (h: ReturnType<typeof createHarness>, json: unknown) => h.call('/api/push/car', { method: 'POST', json });

  it('gives each signed-up phone its own car', async () => {
    const h = seeded();
    expect(await (await find(h, { endpoint: phone('mine') })).json()).toEqual({ key: MINE });
    expect(await (await find(h, { endpoint: phone('his') })).json()).toEqual({ key: HIS });
  });

  it('tells anyone else nothing', async () => {
    const h = seeded();
    for (const endpoint of [phone('stranger'), phone('min'), phone('mine/'), phone('')]) {
      const res = await find(h, { endpoint });
      expect(res.status).toBe(404);
      expect(await res.text()).not.toMatch(/mine-|his--/);
    }
    expect((await find(h, {})).status).toBe(400);
    expect((await find(createHarness(), { endpoint: phone('mine') })).status).toBe(404);
  });
});

describe('errors', () => {
  it('returns ApiError JSON for unknown API routes, including the removed camera and shared-spot APIs', async () => {
    const h = createHarness();
    for (const path of ['/api/nope', '/api/spot', '/api/cameras', '/api/parking/current', '/api/settings']) {
      const res = await h.call(path);
      expect(res.status).toBe(404);
      expect((await json<ApiError>(res)).error).toBe('not_found');
    }
  });

  it('hides internal errors behind a generic 500', async () => {
    const h = createHarness();
    const broken = { get: () => Promise.reject(new Error('KV exploded at secret.ts:12')) } as unknown as KVNamespace;
    const res = await createApp().request('/api/car', { headers: { 'X-Car-Key': 'k'.repeat(22) } }, { ...h.env, PARKING_KV: broken }, h.ctx);
    expect(res.status).toBe(500);
    const text = await res.text();
    expect(JSON.parse(text)).toMatchObject({ error: 'internal_error' });
    expect(text).not.toContain('secret.ts');
  });
});
