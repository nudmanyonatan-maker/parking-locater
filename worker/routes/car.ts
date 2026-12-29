// One car's API. Every call names its car with the X-Car-Key header (the key
// in its private link); without a key the server knows, the answer is a 404.
//   GET    /api/car         {home, spot}
//   PUT    /api/car/home    {lat, lng}
//   PUT    /api/car/spot    {lat, lng, note?, moveBy?, faceId?} -> CarSpot (resets the reminder)
//   DELETE /api/car/spot    {ok: true}
//   POST   /api/car/alerts  PushSubscription: phone notification an hour before moveBy
//   DELETE /api/car/alerts  {endpoint}

import { Hono } from 'hono';
import { CAR_KEY_HEADER } from '../../shared/carLink';
import type { CarSpot } from '../../shared/types';
import { addAlertSub, deleteSpot, findCar, getCarState, putHome, putSpot, removeAlertSub } from '../car';
import { HttpError, readJson, type AppEnv } from '../http';
import { isAllowedPushEndpoint } from '../push';
import { homeBody, parseOrThrow, pushSubscriptionBody, pushUnsubscribeBody, spotBody } from '../validation';

export const carRoutes = new Hono<AppEnv & { Variables: { carKey: string } }>();

carRoutes.use('*', async (c, next) => {
  const car = await findCar(c.env, c.req.header(CAR_KEY_HEADER));
  if (!car) throw new HttpError(404, 'unknown_car', "This link doesn't open a car.");
  c.set('carKey', car.key);
  await next();
});

carRoutes.get('/', async (c) => c.json(await getCarState(c.env, c.get('carKey'))));

carRoutes.put('/home', async (c) => {
  const home = parseOrThrow(homeBody, await readJson(c));
  await putHome(c.env, c.get('carKey'), home);
  return c.json(home);
});

carRoutes.put('/spot', async (c) => {
  const body = parseOrThrow(spotBody, await readJson(c));
  const spot: CarSpot = {
    lat: body.lat,
    lng: body.lng,
    note: (body.note ?? '').trim(),
    moveBy: body.moveBy ?? null,
    createdAt: Date.now(),
    reminderSent: false,
    faceId: body.faceId ?? null,
  };
  await putSpot(c.env, c.get('carKey'), spot);
  return c.json(spot);
});

carRoutes.delete('/spot', async (c) => {
  await deleteSpot(c.env, c.get('carKey'));
  return c.json({ ok: true });
});

carRoutes.post('/alerts', async (c) => {
  const body = parseOrThrow(pushSubscriptionBody, await readJson(c));
  if (!isAllowedPushEndpoint(body.endpoint)) {
    const message = 'Not a known push service endpoint';
    throw new HttpError(400, 'validation_failed', `endpoint: ${message}`, [{ path: 'endpoint', message }]);
  }
  await addAlertSub(c.env, c.get('carKey'), { endpoint: body.endpoint, p256dh: body.keys.p256dh, auth: body.keys.auth }, new URL(c.req.url).origin);
  return c.json({ ok: true });
});

carRoutes.delete('/alerts', async (c) => {
  const { endpoint } = parseOrThrow(pushUnsubscribeBody, await readJson(c));
  await removeAlertSub(c.env, c.get('carKey'), endpoint);
  return c.json({ ok: true });
});
