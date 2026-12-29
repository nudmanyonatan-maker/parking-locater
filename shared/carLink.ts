// A car's private link: /c/<key>/. The key is the only credential, so whoever
// has the link can see and change that car. The app reads it from the page's
// address and sends it to the API in a header (which keeps it out of the logs).

export const CAR_KEY_HEADER = 'X-Car-Key';

/** 128 random bits as base64url. */
const CAR_KEY = /^[A-Za-z0-9_-]{22}$/;

export const isCarKey = (value: unknown): value is string => typeof value === 'string' && CAR_KEY.test(value);

export const carPath = (key: string) => `/c/${key}/`;

/** The key in a page address, or null when it isn't a car's link. */
export function carKeyFrom(pathname: string): string | null {
  const key = /^\/c\/([^/]+)(?:\/|$)/.exec(pathname)?.[1];
  return isCarKey(key) ? key : null;
}
