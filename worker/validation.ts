// Request body schemas (zod v4). Every parse failure becomes a 400
// `validation_failed` ApiError whose details list each problem by field path.

import { z } from 'zod';
import { HttpError } from './http';

const BASE64URL_PATTERN = /^[A-Za-z0-9_-]+={0,2}$/;

export interface ValidationDetail {
  path: string;
  message: string;
}

/** Parse `input` with `schema` or throw a 400 with readable details. */
export function parseOrThrow<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const result = schema.safeParse(input);
  if (result.success) return result.data;
  const details: ValidationDetail[] = result.error.issues.map((issue) => ({
    path: issue.path.map(String).join('.') || '(body)',
    message: issue.message,
  }));
  const first = details[0]!;
  throw new HttpError(400, 'validation_failed', `${first.path}: ${first.message}`, details);
}

const httpsEndpoint = z
  .url({ protocol: /^https$/, error: 'Must be an https URL' })
  .max(1000, 'At most 1000 characters');

export const pushSubscriptionBody = z.object({
  endpoint: httpsEndpoint,
  keys: z.object({
    p256dh: z.string().regex(BASE64URL_PATTERN, 'Must be base64url').max(200, 'At most 200 characters'),
    auth: z.string().regex(BASE64URL_PATTERN, 'Must be base64url').max(100, 'At most 100 characters'),
  }),
});

export const pushUnsubscribeBody = z.object({ endpoint: httpsEndpoint });

export const homeBody = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});

export const spotBody = z.object({
  lat: z.coerce.number().min(-90).max(90),
  lng: z.coerce.number().min(-180).max(180),
  note: z.string().max(200, 'At most 200 characters').optional().catch(''),
  moveBy: z.coerce.number().int().positive().nullable().optional(),
  faceId: z.string().max(160).nullable().optional(),
});
