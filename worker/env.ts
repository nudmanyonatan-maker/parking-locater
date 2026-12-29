// Worker bindings and environment, with light validation.

export interface Env {
  ASSETS?: Fetcher;
  /** The cars: each one's parking spot, home and phones signed up for the reminder (worker/car.ts). */
  PARKING_KV: KVNamespace;
  /** Secret. Discord webhook for the reminder of cars marked `discord` (optional; phones get it as a notification). */
  DISCORD_WEBHOOK_URL?: string;
  /** Secrets for Web Push (base64url). */
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_KEY?: string;
  /** e.g. "mailto:you@example.com" */
  VAPID_SUBJECT?: string;
  APP_VERSION?: string;
}

/** Problems that make a feature unavailable, reported by /api/health. */
export function configProblems(env: Env): Record<'kv' | 'push' | 'discord', string | null> {
  return {
    kv: env.PARKING_KV ? null : 'KV binding "PARKING_KV" is missing; no car can be opened or saved',
    push:
      env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY && env.VAPID_SUBJECT
        ? null
        : 'VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY / VAPID_SUBJECT not set; move-by notifications are off',
    discord: env.DISCORD_WEBHOOK_URL ? null : 'DISCORD_WEBHOOK_URL not set; no Discord copy of the reminder (optional)',
  };
}
