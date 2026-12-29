// The bell on a device that opens more than one car's link. Such a browser has
// a single push subscription, so what is tested is who gets signed up with it.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { alertsState, findMyCar, turnOffAlerts, turnOnAlerts } from '../src/lib/carAlerts';
import type { CarApi } from '../src/lib/api';

const ENDPOINT = 'https://web.push.apple.com/this-phone';

/** A car's API that keeps its signed-up phones, like the server does. */
function fakeCar(key: string) {
  const phones = new Set<string>();
  const car = {
    key,
    alertsOn: vi.fn(async (sub: PushSubscriptionJSON) => (phones.add(sub.endpoint!), { ok: true })),
    alertsOff: vi.fn(async (endpoint: string) => (phones.delete(endpoint), { ok: true })),
  } as unknown as CarApi;
  return { car, phones };
}

describe('alerts on one device, two cars', () => {
  let subscribed: boolean;
  const sub = { endpoint: ENDPOINT, toJSON: () => ({ endpoint: ENDPOINT, keys: {} }), unsubscribe: async () => !(subscribed = false) };
  const mine = () => fakeCar('mine');
  const his = () => fakeCar('his');

  beforeEach(() => {
    subscribed = false;
    const store = new Map<string, string>();
    const pushManager = { getSubscription: async () => (subscribed ? sub : null), subscribe: async () => ((subscribed = true), sub) };
    vi.stubGlobal('window', {
      PushManager: class {},
      Notification: {},
      localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) },
    });
    vi.stubGlobal('Notification', { permission: 'granted', requestPermission: async () => 'granted' });
    vi.stubGlobal('navigator', { userAgent: 'test', platform: 'test', serviceWorker: { ready: Promise.resolve({ pushManager }) } });
    vi.stubGlobal('fetch', async () => Response.json({ enabled: true, publicKey: 'AAAA' }));
  });
  afterEach(() => vi.unstubAllGlobals());

  it("doesn't sign this phone up for a car whose link was only opened", async () => {
    const [a, b] = [mine(), his()];
    await turnOnAlerts(a.car);
    expect(await alertsState(a.car)).toBe('on');
    expect(await alertsState(b.car)).toBe('off');
    expect([...a.phones]).toEqual([ENDPOINT]);
    expect(b.car.alertsOn).not.toHaveBeenCalled();
  });

  it("keeps one car's alerts when the other's are turned off", async () => {
    const [a, b] = [mine(), his()];
    await turnOnAlerts(a.car);
    await turnOnAlerts(b.car);
    await turnOffAlerts(b.car);
    expect(await alertsState(b.car)).toBe('off');
    expect(await alertsState(a.car)).toBe('on');
    expect([...a.phones]).toEqual([ENDPOINT]);
    expect(b.phones.size).toBe(0);
    await turnOffAlerts(a.car);
    expect(subscribed).toBe(false);
  });

  it('is off once the browser has dropped the subscription', async () => {
    const a = mine();
    await turnOnAlerts(a.car);
    subscribed = false;
    expect(await alertsState(a.car)).toBe('off');
  });
});

describe('opening the app at its plain address', () => {
  const sub = { endpoint: ENDPOINT, toJSON: () => ({ endpoint: ENDPOINT, keys: {} }) };
  let subscribed: boolean;
  let registered: boolean;
  const server = vi.fn();

  beforeEach(() => {
    [subscribed, registered] = [true, true];
    server.mockReset().mockImplementation(async () => Response.json({ key: 'mine' }));
    const store = new Map<string, string>();
    const reg = { pushManager: { getSubscription: async () => (subscribed ? sub : null) } };
    vi.stubGlobal('window', {
      PushManager: class {},
      Notification: {},
      localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) },
    });
    vi.stubGlobal('Notification', { permission: 'granted' });
    vi.stubGlobal('navigator', {
      userAgent: 'test',
      platform: 'test',
      serviceWorker: { ready: Promise.resolve(reg), getRegistration: async () => (registered ? reg : undefined) },
    });
    vi.stubGlobal('fetch', server);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("finds the car this phone gets alerts for, and shows its bell as on", async () => {
    expect(await findMyCar()).toBe('mine');
    expect(server).toHaveBeenCalledWith('/api/push/car', expect.objectContaining({ method: 'POST', body: JSON.stringify({ endpoint: ENDPOINT }) }));
    expect(await alertsState(fakeCar('mine').car)).toBe('on');
  });

  it('still opens it after the bell is turned off, or with no connection', async () => {
    await findMyCar();
    subscribed = false;
    server.mockRejectedValue(new TypeError('offline'));
    expect(await findMyCar()).toBe('mine');
  });

  it('finds nothing, without asking the server, on a device with no alerts', async () => {
    subscribed = false;
    expect(await findMyCar()).toBeNull();
    registered = false;
    expect(await findMyCar()).toBeNull();
    expect(server).not.toHaveBeenCalled();
  });

  it("finds nothing for a phone the server doesn't know, but reports a failed request", async () => {
    server.mockImplementation(async () => Response.json({ error: 'unknown_phone', message: 'x' }, { status: 404 }));
    expect(await findMyCar()).toBeNull();
    server.mockRejectedValue(new TypeError('offline'));
    await expect(findMyCar()).rejects.toThrow("Can't reach the server");
  });
});
