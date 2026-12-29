// The cars, one per private link (shared/carLink.ts). In KV:
//   cars          the list of cars (added with scripts/add-car.mjs)
//   spot:<key>    where that car is parked
//   home:<key>    its owner's home
//   alerts:<key>  the phones signed up for its reminder
// The cron sends each car's "move your car" reminder an hour before moveBy.
// It reads the `cars` key instead of listing KV: the free plan allows 1,000
// lists a day and the cron runs 1,440 times.

import { carPath, isCarKey } from '../shared/carLink';
import { prettyStreet } from '../shared/cleaning';
import type { CarSpot, CarState, LatLng } from '../shared/types';
import type { Env } from './env';
import { errorMessage } from './http';
import { sendPush, type PushMessage, type StoredSubscription } from './push';

export const CARS_KEY = 'cars';
const spotKey = (key: string) => `spot:${key}`;
const homeKey = (key: string) => `home:${key}`;
const alertsKey = (key: string) => `alerts:${key}`;
const REMIND_BEFORE_MS = 60 * 60_000;
const GRACE_MS = 2 * 60_000;
/** Phones signed up per car; the oldest drop off past this. */
const MAX_ALERT_SUBS = 10;

export interface CarEntry {
  key: string;
  /** Only for telling the cars apart in KV; the app never shows it. */
  name?: string;
  /** Also post this car's reminder to DISCORD_WEBHOOK_URL. */
  discord?: boolean;
}

interface CarAlerts {
  /** The app's origin, for the notification link (the cron has no request). */
  origin: string | null;
  subs: StoredSubscription[];
}

export async function getCars(env: Env): Promise<CarEntry[]> {
  return (await env.PARKING_KV.get<CarEntry[]>(CARS_KEY, 'json')) ?? [];
}

/** The car behind a key, or null for a missing, malformed or unknown one. */
export async function findCar(env: Env, key: string | undefined): Promise<CarEntry | null> {
  if (!isCarKey(key)) return null;
  return (await getCars(env)).find((car) => car.key === key) ?? null;
}

export async function getCarState(env: Env, key: string): Promise<CarState> {
  const [home, spot] = await Promise.all([env.PARKING_KV.get<LatLng>(homeKey(key), 'json'), getSpot(env, key)]);
  return { home: home ?? null, spot };
}

export async function putHome(env: Env, key: string, home: LatLng): Promise<void> {
  await env.PARKING_KV.put(homeKey(key), JSON.stringify(home));
}

async function getSpot(env: Env, key: string): Promise<CarSpot | null> {
  return (await env.PARKING_KV.get<CarSpot>(spotKey(key), 'json')) ?? null;
}

export async function putSpot(env: Env, key: string, spot: CarSpot): Promise<void> {
  await env.PARKING_KV.put(spotKey(key), JSON.stringify(spot));
}

export async function deleteSpot(env: Env, key: string): Promise<void> {
  await env.PARKING_KV.delete(spotKey(key));
}

async function getAlerts(env: Env, key: string): Promise<CarAlerts> {
  return (await env.PARKING_KV.get<CarAlerts>(alertsKey(key), 'json')) ?? { origin: null, subs: [] };
}

/** Sign a phone up for the car's reminder (replaces the same endpoint). */
export async function addAlertSub(env: Env, key: string, sub: StoredSubscription, origin: string): Promise<void> {
  const { subs } = await getAlerts(env, key);
  const kept = subs.filter((s) => s.endpoint !== sub.endpoint);
  await env.PARKING_KV.put(alertsKey(key), JSON.stringify({ origin, subs: [...kept, sub].slice(-MAX_ALERT_SUBS) }));
}

export async function removeAlertSub(env: Env, key: string, endpoint: string): Promise<void> {
  const alerts = await getAlerts(env, key);
  await env.PARKING_KV.put(alertsKey(key), JSON.stringify({ ...alerts, subs: alerts.subs.filter((s) => s.endpoint !== endpoint) }));
}

/** The car a phone gets alerts for. A push endpoint is a secret URL that only the phone itself (and its push service) knows. */
export async function findCarByPhone(env: Env, endpoint: string): Promise<CarEntry | null> {
  const cars = await getCars(env);
  const alerts = await Promise.all(cars.map((car) => getAlerts(env, car.key)));
  return cars.find((_, i) => alerts[i]!.subs.some((s) => s.endpoint === endpoint)) ?? null;
}

/**
 * Should the cron fire the reminder now? From an hour before moveBy until
 * 2 min after, and only once (reminderSent).
 */
export function shouldFireReminder(spot: CarSpot | null, now: number): boolean {
  if (!spot || spot.moveBy == null || spot.reminderSent) return false;
  const delta = spot.moveBy - now;
  return delta <= REMIND_BEFORE_MS && delta > -GRACE_MS;
}

const nyTime = (ms: number) => new Date(ms).toLocaleString('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit' }).replace(':00', '');

/** "Street cleaning at 11:30 AM on W 188th St (in 58 min)." */
export function reminderMessage(key: string, spot: CarSpot, now: number): PushMessage {
  const street = spot.faceId ? ` on ${prettyStreet(spot.faceId.split('|')[0]!)}` : '';
  const mins = Math.max(0, Math.round(((spot.moveBy ?? now) - now) / 60_000));
  const note = spot.note ? ` 📝 ${spot.note}` : '';
  return {
    title: 'Move your car 🚗',
    body: `Street cleaning at ${nyTime(spot.moveBy ?? now)}${street} (in ${mins} min).${note}`,
    path: carPath(key),
    // Per car, so a phone with two cars' alerts shows both. Part of the key only: push services can read it.
    tag: `car-move-${key.slice(0, 6)}`,
    ttl: 3600,
  };
}

export function buildDiscordPayload(spot: CarSpot): { content: string } {
  const when = new Date(spot.moveBy ?? 0).toLocaleString('en-US', {
    timeZone: 'America/New_York',
    weekday: 'short',
    hour: 'numeric',
    minute: '2-digit',
  });
  const mapLink = `https://maps.apple.com/?daddr=${spot.lat},${spot.lng}&dirflg=w`;
  const noteLine = spot.note ? `\nNote: ${spot.note}` : '';
  return { content: `🚗 Move your car by ${when}.${noteLine}\n📍 ${mapLink}` };
}

/** POST to the Discord webhook; true on a 2xx. */
export async function sendDiscord(webhookUrl: string, payload: { content: string }): Promise<boolean> {
  const res = await fetch(webhookUrl, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
  return res.ok;
}

/** Send one car's move-by reminder once, to every phone signed up for it (and Discord). Retries next minute if nothing got through. */
export async function runReminderCheck(env: Env, car: CarEntry, now: number): Promise<'sent' | 'failed' | 'not_configured' | 'idle'> {
  const spot = await getSpot(env, car.key);
  if (!spot || !shouldFireReminder(spot, now)) return 'idle';
  const alerts = await getAlerts(env, car.key);
  const webhook = car.discord ? env.DISCORD_WEBHOOK_URL : undefined;
  if (!alerts.subs.length && !webhook) return 'not_configured';
  let sent = false;
  const message = reminderMessage(car.key, spot, now);
  for (const sub of alerts.subs) {
    const res = await sendPush(env, sub, message, alerts.origin);
    if (res.ok) sent = true;
    else if (res.gone) await removeAlertSub(env, car.key, sub.endpoint);
    else console.error(`car reminder push failed: ${res.status} ${res.reason ?? ''}`);
  }
  if (webhook) {
    if (await sendDiscord(webhook, buildDiscordPayload(spot))) sent = true;
    else console.error('Discord webhook POST failed');
  }
  if (!sent) return 'failed';
  await putSpot(env, car.key, { ...spot, reminderSent: true });
  return 'sent';
}

/** Cron: check every car. One car's failure doesn't keep another's reminder from going out. */
export async function runAllReminders(env: Env, now: number): Promise<void> {
  const cars = await getCars(env);
  await Promise.all(
    cars.map(async (car, i) => {
      try {
        const result = await runReminderCheck(env, car, now);
        if (result !== 'idle') console.log(`cron: car ${i + 1} move-by reminder ${result}`);
      } catch (e) {
        console.error(`cron: car ${i + 1} reminder check failed: ${errorMessage(e)}`);
      }
    }),
  );
}
