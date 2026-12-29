import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiError, CarSpot, CarState } from '../shared/types';
import { addAlertSub, buildDiscordPayload, reminderMessage, runReminderCheck, shouldFireReminder, type CarEntry } from '../worker/car';
import { scheduled } from '../worker/cron';
import type { Env } from '../worker/env';
import { createHarness, type Harness } from './helpers/harness';
import { memoryKv } from './helpers/kv';

/** Two cars, each with its own link. */
const MINE: CarEntry = { key: 'mine-aaaaaaaaaaaaaaaaa', discord: true };
const HIS: CarEntry = { key: 'his--bbbbbbbbbbbbbbbbb' };
const SPOT = `spot:${MINE.key}`;
const ALERTS = `alerts:${MINE.key}`;

const base: CarSpot = { lat: 40.85, lng: -73.93, note: '', moveBy: null, createdAt: 0, reminderSent: false };
const MIN = 60_000;

describe('shouldFireReminder', () => {
  it('stays quiet without a spot, a move-by time, or once sent', () => {
    expect(shouldFireReminder(null, 0)).toBe(false);
    expect(shouldFireReminder({ ...base, moveBy: null }, 0)).toBe(false);
    expect(shouldFireReminder({ ...base, moveBy: MIN, reminderSent: true }, 0)).toBe(false);
  });
  it('fires from an hour before until 2 minutes after', () => {
    expect(shouldFireReminder({ ...base, moveBy: 61 * MIN }, 0)).toBe(false);
    expect(shouldFireReminder({ ...base, moveBy: 60 * MIN }, 0)).toBe(true);
    expect(shouldFireReminder({ ...base, moveBy: MIN }, 0)).toBe(true);
    expect(shouldFireReminder({ ...base, moveBy: -MIN }, 0)).toBe(true);
    expect(shouldFireReminder({ ...base, moveBy: -3 * MIN }, 0)).toBe(false);
  });
  it('builds the Discord message with time, note and walking link', () => {
    const msg = buildDiscordPayload({ ...base, moveBy: Date.parse('2026-10-09T15:30:00Z'), note: 'Audubon east side' }).content;
    expect(msg).toContain('Move your car by Fri 11:30 AM');
    expect(msg).toContain('Note: Audubon east side');
    expect(msg).toContain('https://maps.apple.com/?daddr=40.85,-73.93&dirflg=w');
  });
  it('writes the phone alert with time, street, minutes left and note', () => {
    const moveBy = Date.parse('2026-10-09T15:30:00Z');
    const msg = reminderMessage(MINE.key, { ...base, moveBy, note: 'Hydrants', faceId: 'WEST 188 STREET|AMSTERDAM AVENUE|AUDUBON AVENUE|S' }, moveBy - 58 * MIN);
    expect(msg).toMatchObject({ title: 'Move your car 🚗', path: `/c/${MINE.key}/`, ttl: 3600 });
    expect(msg.body).toBe('Street cleaning at 11:30 AM on W 188th St (in 58 min). 📝 Hydrants');
  });
  it("tags each car's alert apart, so one never replaces the other's, without giving away the key", () => {
    const [mine, his] = [MINE, HIS].map((car) => reminderMessage(car.key, { ...base, moveBy: MIN }, 0).tag!);
    expect(mine).not.toBe(his);
    // Sent to the push service unencrypted, as the Topic header (at most 32 of these characters).
    expect(mine).toMatch(/^[A-Za-z0-9_-]{1,32}$/);
    expect(mine).not.toContain(MINE.key);
  });
});

describe('runReminderCheck', () => {
  const now = Date.parse('2026-10-09T15:27:00Z');
  const fetchMock = vi.fn();
  beforeEach(() => vi.stubGlobal('fetch', fetchMock));
  afterEach(() => {
    vi.unstubAllGlobals();
    fetchMock.mockReset();
  });

  const envWith = (spot: CarSpot, webhook: string | undefined = 'https://discord.com/api/webhooks/1/x') => {
    const kv = memoryKv();
    kv.data.set('cars', JSON.stringify([MINE, HIS]));
    kv.data.set(SPOT, JSON.stringify(spot));
    return { env: { PARKING_KV: kv, DISCORD_WEBHOOK_URL: webhook } as unknown as Env, kv };
  };

  it('posts once and marks the reminder sent', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
    const { env, kv } = envWith({ ...base, moveBy: now + 3 * MIN });
    expect(await runReminderCheck(env, MINE, now)).toBe('sent');
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(JSON.parse(kv.data.get(SPOT)!).reminderSent).toBe(true);
    expect(await runReminderCheck(env, MINE, now + MIN)).toBe('idle');
  });
  it('retries after a failed post and reports a missing webhook', async () => {
    fetchMock.mockResolvedValue(new Response('nope', { status: 500 }));
    const { env, kv } = envWith({ ...base, moveBy: now + 3 * MIN });
    expect(await runReminderCheck(env, MINE, now)).toBe('failed');
    expect(JSON.parse(kv.data.get(SPOT)!).reminderSent).toBe(false);
    expect(await runReminderCheck(envWith({ ...base, moveBy: now }, '').env, MINE, now)).toBe('not_configured');
  });
  it('sends the phone alert and drops phones that unsubscribed', async () => {
    const { env, kv } = envWith({ ...base, moveBy: now + 30 * MIN }, '');
    Object.assign(env, { VAPID_PUBLIC_KEY: 'x', VAPID_PRIVATE_KEY: 'y', VAPID_SUBJECT: 'https://example.test' });
    await addAlertSub(env, MINE.key, { endpoint: 'https://web.push.apple.com/gone', p256dh: 'a', auth: 'b' }, 'https://app.test');
    const push = await import('../worker/push');
    const send = vi.spyOn(push, 'sendPush').mockImplementation(async (_env, sub) =>
      sub.endpoint.endsWith('gone') ? { ok: false, status: 410, gone: true } : { ok: true, status: 201, gone: false },
    );
    expect(await runReminderCheck(env, MINE, now)).toBe('failed');
    expect(JSON.parse(kv.data.get(ALERTS)!).subs).toEqual([]);
    await addAlertSub(env, MINE.key, { endpoint: 'https://web.push.apple.com/phone', p256dh: 'a', auth: 'b' }, 'https://app.test');
    expect(await runReminderCheck(env, MINE, now)).toBe('sent');
    expect(send).toHaveBeenLastCalledWith(env, expect.objectContaining({ endpoint: 'https://web.push.apple.com/phone' }), expect.objectContaining({ title: 'Move your car 🚗' }), 'https://app.test');
    expect(JSON.parse(kv.data.get(SPOT)!).reminderSent).toBe(true);
    send.mockRestore();
  });
  it('is what the every-minute cron runs, and a failure there never throws', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
    const { env, kv } = envWith({ ...base, moveBy: now + 3 * MIN });
    await scheduled({ scheduledTime: now, cron: '* * * * *', noRetry() {} } as ScheduledController, env);
    expect(JSON.parse(kv.data.get(SPOT)!).reminderSent).toBe(true);
    const broken = { ...env, PARKING_KV: { get: () => Promise.reject(new Error('KV down')) } } as unknown as Env;
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    await expect(scheduled({ scheduledTime: now, cron: '* * * * *', noRetry() {} } as ScheduledController, broken)).resolves.toBeUndefined();
    expect(err).toHaveBeenCalledWith(expect.stringContaining('reminder check failed'));
    err.mockRestore();
  });
  it("posts to Discord only for cars marked for it", async () => {
    const { env, kv } = envWith({ ...base });
    kv.data.set(`spot:${HIS.key}`, JSON.stringify({ ...base, moveBy: now + 3 * MIN }));
    expect(await runReminderCheck(env, HIS, now)).toBe('not_configured');
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("reminds each car's own phones, with its own link, even when another car's check fails", async () => {
    const { env, kv } = envWith({ ...base, moveBy: now + 3 * MIN }, '');
    kv.data.set(SPOT, '{broken');
    kv.data.set(`spot:${HIS.key}`, JSON.stringify({ ...base, moveBy: now + 3 * MIN }));
    await addAlertSub(env, MINE.key, { endpoint: 'https://web.push.apple.com/mine', p256dh: 'a', auth: 'b' }, 'https://app.test');
    await addAlertSub(env, HIS.key, { endpoint: 'https://web.push.apple.com/his', p256dh: 'a', auth: 'b' }, 'https://app.test');
    const push = await import('../worker/push');
    const send = vi.spyOn(push, 'sendPush').mockResolvedValue({ ok: true, status: 201, gone: false });
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    await scheduled({ scheduledTime: now, cron: '* * * * *', noRetry() {} } as ScheduledController, env);
    expect(send).toHaveBeenCalledOnce();
    expect(send.mock.calls[0]![1].endpoint).toBe('https://web.push.apple.com/his');
    expect(send.mock.calls[0]![2].path).toBe(`/c/${HIS.key}/`);
    expect(err).toHaveBeenCalledWith(expect.stringContaining('car 1 reminder check failed'));
    // The key is the credential: never in the logs.
    for (const call of [...err.mock.calls, ...log.mock.calls]) expect(String(call[0])).not.toMatch(/aaaaa|bbbbb/);
    send.mockRestore();
    err.mockRestore();
    log.mockRestore();
  });
});

describe('/api/car', () => {
  let h: Harness;
  const as = (car: CarEntry, path = '', init: Parameters<Harness['call']>[1] = {}) => h.call(`/api/car${path}`, { ...init, headers: { 'X-Car-Key': car.key } });
  const state = async (car: CarEntry) => (await (await as(car)).json()) as CarState;
  beforeEach(() => {
    h = createHarness();
    h.kv.data.set('cars', JSON.stringify([MINE, HIS]));
  });

  it('starts empty, then saves, reads and clears the home and spot', async () => {
    expect(await state(MINE)).toEqual({ home: null, spot: null });
    const moveBy = Date.parse('2026-10-09T15:30:00Z');
    const faceId = 'WEST 181 STREET|AUDUBON AVENUE|ST NICHOLAS AVENUE|N';
    const put = await as(MINE, '/spot', { method: 'PUT', json: { lat: 40.8491, lng: -73.9331, note: ' north side ', moveBy, faceId } });
    expect(put.status).toBe(200);
    const saved = (await put.json()) as CarSpot;
    expect(saved).toMatchObject({ lat: 40.8491, lng: -73.9331, note: 'north side', moveBy, reminderSent: false, faceId });
    expect((await as(MINE, '/home', { method: 'PUT', json: { lat: 40.85, lng: -73.93 } })).status).toBe(200);
    expect(await state(MINE)).toEqual({ home: { lat: 40.85, lng: -73.93 }, spot: saved });
    expect((await as(MINE, '/spot', { method: 'DELETE' })).status).toBe(200);
    expect(await state(MINE)).toEqual({ home: { lat: 40.85, lng: -73.93 }, spot: null });
  });

  it("never shows or changes another link's car", async () => {
    await as(MINE, '/spot', { method: 'PUT', json: { lat: 40.85, lng: -73.93 } });
    await as(MINE, '/home', { method: 'PUT', json: { lat: 40.851, lng: -73.931 } });
    await as(MINE, '/alerts', { method: 'POST', json: { endpoint: 'https://web.push.apple.com/mine', keys: { p256dh: 'aa', auth: 'bb' } } });
    const mine = await state(MINE);
    expect(await state(HIS)).toEqual({ home: null, spot: null });
    await as(HIS, '/spot', { method: 'PUT', json: { lat: 40.86, lng: -73.92 } });
    await as(HIS, '/home', { method: 'PUT', json: { lat: 40.861, lng: -73.921 } });
    await as(HIS, '/alerts', { method: 'DELETE', json: { endpoint: 'https://web.push.apple.com/mine' } });
    await as(HIS, '/spot', { method: 'DELETE' });
    expect(await state(MINE)).toEqual(mine);
    expect(JSON.parse(h.kv.data.get(ALERTS)!).subs).toHaveLength(1);
  });

  it('answers 404 and saves nothing without a key it knows', async () => {
    const before = [...h.kv.data];
    for (const key of [undefined, '', 'short', 'x'.repeat(22), `${MINE.key}x`, MINE.key.toUpperCase()]) {
      const headers: Record<string, string> = key === undefined ? {} : { 'X-Car-Key': key };
      for (const [path, init] of [
        ['', {}],
        ['/spot', { method: 'PUT', json: { lat: 40.85, lng: -73.93 } }],
        ['/spot', { method: 'DELETE' }],
        ['/home', { method: 'PUT', json: { lat: 40.85, lng: -73.93 } }],
      ] as const) {
        const res = await h.call(`/api/car${path}`, { ...init, headers });
        expect(res.status).toBe(404);
        expect(((await res.json()) as ApiError).error).toBe('unknown_car');
      }
    }
    expect([...h.kv.data]).toEqual(before);
  });

  it('answers 404 to everyone before any car is added', async () => {
    h.kv.data.delete('cars');
    expect((await as(MINE)).status).toBe(404);
  });

  it('signs a phone up for alerts and off again', async () => {
    const sub = { endpoint: 'https://web.push.apple.com/abc', keys: { p256dh: 'BEl62iUYgUivxIkv69yViEuiBIa', auth: 'tBHItJI5svbpez7KI4CCXg' } };
    expect((await as(MINE, '/alerts', { method: 'POST', json: sub })).status).toBe(200);
    expect((await as(MINE, '/alerts', { method: 'POST', json: { ...sub, endpoint: 'https://evil.example/x' } })).status).toBe(400);
    expect((await as(MINE, '/alerts', { method: 'DELETE', json: { endpoint: sub.endpoint } })).status).toBe(200);
    expect(JSON.parse(h.kv.data.get(ALERTS)!).subs).toEqual([]);
  });

  it('rejects bad input', async () => {
    expect((await as(MINE, '/spot', { method: 'PUT', json: { lat: 'x', lng: -73.93 } })).status).toBe(400);
    expect((await as(MINE, '/spot', { method: 'PUT', body: '{oops' })).status).toBe(400);
    expect((await as(MINE, '/home', { method: 'PUT', json: { lat: null, lng: -73.93 } })).status).toBe(400);
    expect((await as(MINE, '/home', { method: 'PUT', json: { lat: 95, lng: -73.93 } })).status).toBe(400);
  });
});
