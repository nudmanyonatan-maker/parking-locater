// The page at a car's private link, /c/<key>/. It is the same app as at "/";
// what differs is its address. The app reads the key from it, and because the
// manifest is linked and written with relative URLs, "Add to Home Screen"
// makes an app that opens this link again.

import { Hono } from 'hono';
import type { AppContext, AppEnv } from './http';

export const pageRoutes = new Hono<AppEnv>();

async function asset(c: AppContext, path: string): Promise<Response> {
  if (!c.env.ASSETS) return c.notFound();
  const res = await c.env.ASSETS.fetch(new Request(new URL(path, c.req.url), c.req.raw));
  const page = new Response(res.body, res);
  // The address is the credential: keep it out of search results and off other sites' logs.
  page.headers.set('X-Robots-Tag', 'noindex');
  page.headers.set('Referrer-Policy', 'same-origin');
  return page;
}

// Without its last slash the relative manifest URL would lose the key.
pageRoutes.get('/:key', (c) => {
  const url = new URL(c.req.url);
  return c.redirect(`${url.pathname}/${url.search}`, 302);
});
pageRoutes.get('/:key/', (c) => asset(c, '/'));
pageRoutes.get('/:key/manifest.webmanifest', (c) => asset(c, '/manifest.webmanifest'));
