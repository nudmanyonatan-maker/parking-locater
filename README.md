# Parking Locator

A personal "where's my car" app for around 403 Audubon Ave (Washington Heights), installable as a PWA. It is one full-screen map:

- **I parked here** (GPS) or set the spot on the map, then find the car again: distance, walking time, and walking directions in Apple Maps.
- The **move-by time comes from the block's street-cleaning signs**, with a countdown on the sign at the top. The bell sends a phone notification an hour before (and, if set up, a Discord message).
- **Hydrants** are marked on the map, and the card warns when the car is parked next to one.
- With no car saved, the sign at the top suggests the side near home you can stay on the longest.

> Alternate-side rules are suspended on holidays and the sign data can be out of date. Always check the signs at the curb.

- Frontend: React 19 + TypeScript + Vite 8, Lucide icons, MapLibre + OpenFreeMap tiles, light/dark, safe areas, PWA. The look borrows from NYC curbside signs: Overpass type (from the Highway Gothic road-sign lettering), white sign plates, street-sign green for actions, regulation red for street cleaning.
- Backend: one Cloudflare Worker (Hono) that also serves the app. KV holds the car spot and the phones signed up for the reminder; a cron runs every minute to send the reminder.
- Data: NYC DOT parking-sign open data for street cleaning (`src/data/street-cleaning.json`) and NYC DEP hydrant locations (`src/data/hydrants.json`), both bundled into the app.

This repo started as the "Where's My Car" app (`docs/superpowers/`). A camera-based parking finder was added later and removed in December 2026 (it wasn't helpful in practice); it is in the git history if it's ever wanted again.

---

## How it works

### Street cleaning
`scripts/fetch_street_cleaning.py` pulls every broom-symbol sign within ~0.4 mi of home from NYC DOT's *Parking Regulation Locations and Signs* dataset (`nfid-uabd`), groups them into block faces (street, cross streets, side) and keeps each sign's position and text. `shared/cleaning.ts` parses the texts ("FRIDAY 11:30AM-1PM", "8AM-8:30AM EXCEPT SUNDAY"), finds the next cleaning in New York time, and finds the block face a car is on (nearest face, other side offered as a one-tap switch; on long blocks the nearest sign's rule wins). The `Street-cleaning data` workflow refreshes the file monthly. Holiday suspensions aren't in the data; check @NYCASP.

### Hydrants
`scripts/fetch_hydrants.py` pulls hydrants within 1 km of home from NYC DEP's citywide hydrants dataset (`5bgh-vtsn`). The map shows them when zoomed in, and the car card warns when the car is within 5 ft (`shared/car.ts`; NYC's actual rule is 15 ft, 5 ft is a deliberate choice). The `Hydrant data` workflow refreshes the file.

### The reminder
`worker/car.ts` keeps the spot in KV (key `spot`) and the phones that tapped the bell (key `car-alerts`). The cron (`worker/cron.ts`) checks every minute and, from an hour before the move-by time, sends one Web Push notification to each phone, plus a Discord message if `DISCORD_WEBHOOK_URL` is set. If nothing gets through it retries the next minute.

---

## Repository layout

```
src/                 React app: the car map
shared/              code used by both sides: types, street-cleaning rules, the car's size
worker/              Cloudflare Worker: Hono API (/api/spot, /api/push/config, /api/health), push, cron
scripts/             street-cleaning and hydrant fetches, VAPID keys, KV setup, map-look screenshots
tests/               Vitest (unit + API tests with an in-memory KV)
public/              manifest, icons, service worker (push + offline shell)
```

Workflows: `deploy.yml` (check + deploy), `street-cleaning.yml` and `hydrants.yml` (data refreshes), `map-preview.yml` (screenshots of the map looks).

---

## Setup

Requirements: Node 22+, npm, a Cloudflare account (free plan works).

```bash
npm install
cp .dev.vars.example .dev.vars   # optional: VAPID keys, Discord webhook
npm run dev                      # http://localhost:5173 (KV is simulated locally; no login needed)
```

Trigger the cron locally: `curl "http://localhost:5173/cdn-cgi/local/scheduled?cron=*+*+*+*+*"`.

### Checks
```bash
npm run typecheck    # wrangler types + tsc -b (app, worker, node configs)
npm run lint
npm test             # vitest
npm run build
npm run check        # all of the above
```

---

## Deploying to Cloudflare

### Option 1: GitHub Actions (recommended)

`.github/workflows/deploy.yml` runs typecheck, lint, tests and build on every push and pull request. Pushes to `main` (and manual runs) also deploy when these repository secrets exist (Settings → Secrets and variables → Actions). The app's link is `parking-locator.<that account's workers.dev subdomain>.workers.dev`.

| Secret | Required | Notes |
|---|---|---|
| `CLOUDFLARE_API_TOKEN` | yes | The "Edit Cloudflare Workers" template is enough. |
| `CLOUDFLARE_ACCOUNT_ID` | yes | Dashboard → Workers & Pages → right sidebar |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | optional | From `npm run vapid`. If absent, the workflow generates a pair once and stores it on the Worker. |
| `DISCORD_WEBHOOK_URL` | optional | A Discord copy of the "move your car" reminder (Discord channel → Edit → Integrations → Webhooks → Copy URL). |

What the workflow does: `npm run kv:ensure` checks the car-spot KV namespace (keeps the configured one if it's in the account, else finds or creates `parking-locator-spot` and writes its id into `wrangler.jsonc`). Then it builds, runs `wrangler deploy`, sets the secrets, smoke-tests `/api/health`, and prints the `*.workers.dev` URL in the run summary.

### Option 2: from your machine

```bash
npx wrangler login
npm run deploy                                                           # build + wrangler deploy
node scripts/generate-vapid-keys.mjs --json | npx wrangler secret bulk   # once; reads stdin, nothing written to disk
```

Change `VAPID_SUBJECT` in `wrangler.jsonc` to a `mailto:` address you own (push services use it as a contact).

### Logs
```bash
npx wrangler tail            # live logs (npm run logs)
```
Observability is enabled in `wrangler.jsonc`, so logs are also under Workers & Pages → parking-locator → Logs.

---

## Using it

1. Open the app on your phone → Share → **Add to Home Screen**.
2. Before you park, the sign at the top suggests the side near home that stays clean the longest. At the car, tap **I parked here** (or **Set it on the map instead** and drag the map under the pin). The app finds the block side and its street-cleaning schedule, and the sign shows **Move by** with a countdown; its border turns amber 30 minutes before and red once it's time. The bell asks for a phone alert an hour before. Wrong side? Tap "Parked on the … side?".
3. Later: the card at the bottom says how far the car is and how long the walk is; **Walk to car** opens Apple Maps walking directions. **Move pin** re-places it (or drag the pin), **Got my car** clears it.

The car spot API needs no token (single user, as in the original app). For privacy, put the Worker behind **Cloudflare Access** (Zero Trust → Access → Applications → self-hosted, your email); it's free for up to 50 users and needs no code changes.

### Notifications
Web Push uses VAPID with `aes128gcm` encryption, via `@block65/webcrypto-web-push`, which uses WebCrypto only. Payloads use the Declarative Web Push format, which iOS 18.4+ shows without waking the service worker. On iPhone, push only works for the **Home Screen app** on iOS 16.4+.

---

## Cost (personal use)

| Item | Usage | Cost |
|---|---|---|
| Workers (Free) | 100k requests/day included. A day of use is a few dozen API calls; the cron runs 1,440×/day and only reads one KV key unless a reminder is due. | $0 |
| Workers KV (Free) | 100k reads / 1k writes per day included. | $0 |
| Static assets | Not billed as Worker requests | $0 |

---

## Known limitations

- **Street-cleaning data** comes from DOT's sign database, which can lag the signs on the street, and holiday suspensions aren't in it.
- **Block-side matching** picks the nearest block face to the pin; at corners or with a rough GPS fix it can pick the wrong side, which is why the card offers "Parked on the … side?".
- **One car, one spot.** The spot API is open and holds a single spot.
