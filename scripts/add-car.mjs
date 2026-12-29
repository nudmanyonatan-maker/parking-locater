#!/usr/bin/env node
// Adds a car and prints its private link. Whoever has the link can see and
// change that car, so give it only to the car's owner, and never commit it.
//
//   npm run add-car -- --name "Sam"            a car on the live app
//   npm run add-car -- --name "Test" --local   a car for `npm run dev`
//
// --name is only for telling cars apart in KV. --discord also posts the car's
// reminder to DISCORD_WEBHOOK_URL. Needs `wrangler login` (or
// CLOUDFLARE_API_TOKEN + CLOUDFLARE_ACCOUNT_ID) unless --local.
// To close a link, delete its entry from the "cars" key in the KV namespace.

import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';

const { values: opts } = parseArgs({ options: { name: { type: 'string' }, discord: { type: 'boolean' }, local: { type: 'boolean' } } });

const kv = (...args) =>
  execFileSync('npx', ['wrangler', 'kv', 'key', ...args, '--binding', 'PARKING_KV', opts.local ? '--local' : '--remote'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
  });
const parse = (out) => JSON.parse(out.slice(out.search(/[[{]/))); // skip any banner before the JSON

// Ask whether the list exists rather than treating a failed read as "no cars yet": that would drop every other link.
const exists = parse(kv('list', '--prefix', 'cars')).some((k) => k.name === 'cars');
const cars = exists ? parse(kv('get', 'cars')) : [];
if (!Array.isArray(cars)) throw new Error('The "cars" key in KV is not a list; not touching it.');

const car = { key: randomBytes(16).toString('base64url'), ...(opts.name && { name: opts.name }), ...(opts.discord && { discord: true }) };
kv('put', 'cars', JSON.stringify([...cars, car]));

const live = /"VAPID_SUBJECT":\s*"(https:[^"]+)"/.exec(readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8'))?.[1];
const origin = opts.local ? 'http://localhost:5173' : (live ?? "(your app's address)");
console.log(`\nAdded. ${opts.name ?? 'The car'}'s private link (it can take a minute to start working):\n\n  ${origin}/c/${car.key}/\n`);
