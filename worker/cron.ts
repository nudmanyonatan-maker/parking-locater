// Cron trigger (every minute, see wrangler.jsonc): the "move your car"
// reminder, sent an hour before the street-cleaning time (worker/car.ts).

import { runReminderCheck } from './car';
import type { Env } from './env';
import { errorMessage } from './http';

export async function scheduled(controller: ScheduledController, env: Env): Promise<void> {
  try {
    const reminder = await runReminderCheck(env, controller.scheduledTime);
    if (reminder !== 'idle') console.log(`cron: move-by reminder ${reminder}`);
  } catch (e) {
    console.error(`cron: reminder check failed: ${errorMessage(e)}`);
  }
}
