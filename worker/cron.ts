// Cron trigger (every minute, see wrangler.jsonc): each car's "move your car"
// reminder, sent an hour before the street-cleaning time (worker/car.ts).

import { runAllReminders } from './car';
import type { Env } from './env';
import { errorMessage } from './http';

export async function scheduled(controller: ScheduledController, env: Env): Promise<void> {
  try {
    await runAllReminders(env, controller.scheduledTime);
  } catch (e) {
    console.error(`cron: reminder check failed: ${errorMessage(e)}`);
  }
}
