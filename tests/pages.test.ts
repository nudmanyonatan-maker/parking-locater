// The page and manifest at a car's private link, and the address itself.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { carKeyFrom, carPath } from '../shared/carLink';
import { createHarness } from './helpers/harness';

const KEY = 'AbC-123_xyzAbC-123_xyz';
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

/** Stands in for Cloudflare's static assets; answers with the path it was asked for. */
const ASSETS = { fetch: async (req: Request) => new Response(new URL(req.url).pathname, { status: 200 }) } as unknown as Fetcher;

describe('the private link', () => {
  it('serves the app and the manifest at its own address, out of search results', async () => {
    const h = createHarness({ ASSETS });
    for (const [path, asset] of [
      [carPath(KEY), '/'],
      [`${carPath(KEY)}manifest.webmanifest`, '/manifest.webmanifest'],
    ]) {
      const res = await h.call(path!);
      expect(res.status).toBe(200);
      expect(await res.text()).toBe(asset);
      expect(res.headers.get('X-Robots-Tag')).toBe('noindex');
      expect(res.headers.get('Referrer-Policy')).toBe('same-origin');
    }
  });

  it('adds a missing last slash, so the installed app keeps the key', async () => {
    const res = await createHarness({ ASSETS }).call(`/c/${KEY}?map=clean`);
    expect(res.status).toBe(302);
    expect(res.headers.get('Location')).toBe(`/c/${KEY}/?map=clean`);
  });

  it('makes a Home Screen app that opens this link again', () => {
    const page = new URL(`https://app.test${carPath(KEY)}`);
    const href = /<link rel="manifest" href="([^"]+)"/.exec(read('index.html'))![1]!;
    const manifestUrl = new URL(href, page);
    expect(manifestUrl.pathname).toBe(`/c/${KEY}/manifest.webmanifest`);
    const manifest = JSON.parse(read('public/manifest.webmanifest')) as { start_url: string; scope: string; id?: string; icons: { src: string }[] };
    expect(new URL(manifest.start_url, manifestUrl).href).toBe(page.href);
    expect(new URL(manifest.scope, manifestUrl).pathname).toBe('/');
    expect(manifest.id).toBeUndefined(); // so that each link is its own app
    for (const icon of manifest.icons) expect(new URL(icon.src, manifestUrl).pathname).toMatch(/^\/icons\//);
  });

  it('is read from the page address, with or without the last slash', () => {
    expect(carKeyFrom(`/c/${KEY}/`)).toBe(KEY);
    expect(carKeyFrom(`/c/${KEY}`)).toBe(KEY);
    for (const path of ['/', '/c', '/c/', '/c/short/', `/c/${KEY}x/`, `/x/${KEY}/`, '/find']) expect(carKeyFrom(path)).toBeNull();
  });
});
