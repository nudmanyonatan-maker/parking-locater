// GET  /api/push/config  {enabled, publicKey}: whether the phone can sign up
//      for the move-by reminder (POST /api/car/alerts does the signing up).
// POST /api/push/car     {endpoint} -> {key}: the car a signed-up phone gets
//      alerts for. Lets an app installed from the plain address open its car.

import { Hono } from 'hono';
import type { PushConfigResponse } from '../../shared/types';
import { findCarByPhone } from '../car';
import { HttpError, readJson, type AppEnv } from '../http';
import { pushConfigured } from '../push';
import { parseOrThrow, pushEndpointBody } from '../validation';

export const pushRoutes = new Hono<AppEnv>();

pushRoutes.get('/config', (c) => {
  const body: PushConfigResponse = { enabled: pushConfigured(c.env), publicKey: c.env.VAPID_PUBLIC_KEY ?? null };
  return c.json(body);
});

pushRoutes.post('/car', async (c) => {
  const { endpoint } = parseOrThrow(pushEndpointBody, await readJson(c));
  const car = await findCarByPhone(c.env, endpoint);
  if (!car) throw new HttpError(404, 'unknown_phone', "This phone isn't signed up for a car.");
  return c.json({ key: car.key });
});
