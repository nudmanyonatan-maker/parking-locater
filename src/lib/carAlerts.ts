// Phone alert an hour before "Move by" (Web Push through public/sw.js).
// On iPhone, web notifications only work in the Home Screen app.
//
// A browser has one push subscription for the whole app, but may open more
// than one car's link (yours, and one you are about to send). So this device
// remembers which cars it asked alerts for, and is only signed up for those.

import { findPhonesCar, getPushConfig, type CarApi } from './api';

/** on/off; 'home-screen': iPhone Safari tab, add to Home Screen first; 'unsupported': no push here. */
export type AlertsState = 'on' | 'off' | 'home-screen' | 'unsupported';

const isIos = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const standalone = () =>
  window.matchMedia?.('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;

const subscription = async () => (await navigator.serviceWorker.ready).pushManager.getSubscription();

const CARS_KEY = 'alerts-for';

function stored(name: string): string | null {
  try {
    return window.localStorage.getItem(name);
  } catch {
    return null; // Storage blocked.
  }
}

function store(name: string, value: string): void {
  try {
    window.localStorage.setItem(name, value);
  } catch {
    // Storage blocked: alerts still arrive, but the bell shows off after a reload.
  }
}

/** Keys of the cars this device gets alerts for. */
function alertCars(): string[] {
  try {
    const cars = JSON.parse(stored(CARS_KEY) ?? '[]') as unknown;
    return Array.isArray(cars) ? cars.filter((c): c is string => typeof c === 'string') : [];
  } catch {
    return []; // Bad JSON.
  }
}

const setAlertCars = (cars: string[]) => store(CARS_KEY, JSON.stringify(cars));

export async function alertsState(car: CarApi): Promise<AlertsState> {
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
    return isIos() && !standalone() ? 'home-screen' : 'unsupported';
  }
  if (Notification.permission !== 'granted' || !alertCars().includes(car.key)) return 'off';
  const sub = await subscription();
  if (!sub) return 'off';
  // Re-send it: the server drops phones whose subscription expired, and this costs one small request.
  await car.alertsOn(sub.toJSON()).catch(() => undefined);
  return 'on';
}

function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const raw = atob(base64url.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (base64url.length % 4)) % 4));
  return Uint8Array.from(raw, (ch) => ch.charCodeAt(0));
}

export async function turnOnAlerts(car: CarApi): Promise<void> {
  const config = await getPushConfig();
  if (!config.enabled || !config.publicKey) throw new Error("Alerts aren't set up on the server yet.");
  if ((await Notification.requestPermission()) !== 'granted') throw new Error('Notifications are blocked. Allow them for this app in Settings.');
  const reg = await navigator.serviceWorker.ready;
  const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(config.publicKey) }));
  await car.alertsOn(sub.toJSON());
  setAlertCars([...new Set([...alertCars(), car.key])]);
}

export async function turnOffAlerts(car: CarApi): Promise<void> {
  const others = alertCars().filter((key) => key !== car.key);
  const sub = await subscription();
  if (sub) {
    await car.alertsOff(sub.endpoint);
    // The subscription is shared by every car on this device: keep it while another one uses it.
    if (!others.length) await sub.unsubscribe();
  }
  setAlertCars(others);
}

const MY_CAR_KEY = 'my-car';

/**
 * The car to open at the app's plain address: the one this phone gets alerts
 * for. Home Screen apps added before each car had its own link start there.
 * It is remembered, so it still opens once the bell is off. Null: none.
 */
export async function findMyCar(): Promise<string | null> {
  const known = stored(MY_CAR_KEY);
  if (known) return known;
  // Not `ready`, which never settles on a device without a service worker.
  const reg = await navigator.serviceWorker?.getRegistration();
  const sub = await reg?.pushManager?.getSubscription();
  const key = sub ? await findPhonesCar(sub.endpoint) : null;
  if (!key) return null;
  setAlertCars([...new Set([...alertCars(), key])]);
  store(MY_CAR_KEY, key);
  return key;
}
