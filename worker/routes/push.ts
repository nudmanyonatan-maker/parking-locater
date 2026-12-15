// GET /api/push/config  {enabled, publicKey}: whether the phone can sign up
// for the move-by reminder (POST /api/spot/alerts does the signing up).

import { Hono } from 'hono';
import type { PushConfigResponse } from '../../shared/types';
import type { AppEnv } from '../http';
import { pushConfigured } from '../push';

export const pushRoutes = new Hono<AppEnv>();

pushRoutes.get('/config', (c) => {
  const body: PushConfigResponse = { enabled: pushConfigured(c.env), publicKey: c.env.VAPID_PUBLIC_KEY ?? null };
  return c.json(body);
});
