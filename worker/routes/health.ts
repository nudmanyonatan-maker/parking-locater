// GET /api/health: can the car spots be stored, and can the reminder go out.
// Discord is an optional extra, so it never makes the app unhealthy.

import { Hono } from 'hono';
import type { HealthResponse } from '../../shared/types';
import { CARS_KEY } from '../car';
import { configProblems } from '../env';
import { errorMessage, type AppEnv } from '../http';

export const healthRoutes = new Hono<AppEnv>();

healthRoutes.get('/health', async (c) => {
  const checks: HealthResponse['checks'] = {};
  let kvOk = false;
  try {
    if (!c.env.PARKING_KV) throw new Error(configProblems(c.env).kv ?? 'KV missing');
    await c.env.PARKING_KV.get(CARS_KEY);
    kvOk = true;
    checks.kv = { ok: true };
  } catch (e) {
    checks.kv = { ok: false, detail: errorMessage(e) };
  }

  const problems = configProblems(c.env);
  for (const key of ['push', 'discord'] as const) {
    const problem = problems[key];
    checks[key] = problem ? { ok: false, detail: problem } : { ok: true };
  }

  const body: HealthResponse = { ok: kvOk, time: new Date().toISOString(), version: c.env.APP_VERSION ?? 'dev', checks };
  return c.json(body, kvOk ? 200 : 503);
});
