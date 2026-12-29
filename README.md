# Parking Locator

A "where's my car" app for Washington Heights, installable as a PWA. Each car has its own **private link** (`/c/<key>/`) with its own spot, home and alerts, so several people can use one deployment without seeing each other's cars. Behind a link is one full-screen map:

- **I parked here** (GPS) or set the spot on the map, then find the car again: distance, walking time, and walking directions in Apple Maps.
- The **move-by time comes from the block's street-cleaning signs**, with a countdown on the sign at the top. The bell sends a phone notification an hour before (and, if set up, a Discord message).
- **Hydrants** are marked on the map, and the card warns when the car is parked next to one.
- With no car saved, the sign at the top suggests the side near home you can stay on the longest.
- Where it has no street-cleaning sign it can read, it says "Check the signs" rather than guess.

> Alternate-side rules are suspended on holidays and the sign data can be out of date. Always check the signs at the curb.

- Frontend: React 19 + TypeScript + Vite 8, Lucide icons, MapLibre + OpenFreeMap tiles, light/dark, safe areas, PWA. The look borrows from NYC curbside signs: Overpass type (from the Highway Gothic road-sign lettering), white sign plates, street-sign green for actions, regulation red for street cleaning.
- Backend: one Cloudflare Worker (Hono) that also serves the app. KV holds each car's spot, its owner's home and the phones signed up for its reminder; a cron runs every minute to send the reminders.
- Data: NYC DOT parking-sign open data for street cleaning (`src/data/street-cleaning.json`) and NYC DEP hydrant locations (`src/data/hydrants.json`), both bundled into the app.

This repo started as the "Where's My Car" app (`docs/superpowers/`). A camera-based parking finder was added later and removed in December 2026 (it wasn't helpful in practice); it is in the git history if it's ever wanted again.

---

## How it works

### Private links
A car is an entry in the KV key `cars`, with a random 128-bit key. The page at `/c/<key>/` is the same app as at `/`; it reads the key from its address and sends it to the API in the `X-Car-Key` header (`shared/carLink.ts`). The API answers 404 without a key it knows (`worker/routes/car.ts`), and the plain address shows no car, except to a phone already signed up for one's alerts: it proves which car with its push endpoint, a secret only that phone has, and is sent there (`src/pages/PlainAddress.tsx`), so Home Screen apps from before the links keep working. The manifest is linked with a relative URL, so "Add to Home Screen" makes an app that opens that link again.

**The link is the credential:** whoever has it can see and change that car. This repo is public, so never put a link in it, in an issue or in a workflow input.

### Street cleaning
`scripts/fetch_street_cleaning.py` pulls every broom-symbol sign within ~1.1 mi of the middle of Washington Heights from NYC DOT's *Parking Regulation Locations and Signs* dataset (`nfid-uabd`), groups them into block faces (street, cross streets, side) and keeps each sign's position and text. `shared/cleaning.ts` parses the texts ("FRIDAY 11:30AM-1PM", "8AM-8:30AM EXCEPT SUNDAY"), finds the next cleaning in New York time, and finds the block face a car is on (nearest face, other side offered as a one-tap switch; on long blocks the nearest sign's rule wins). The `Street-cleaning data` workflow refreshes the file monthly. Holiday suspensions aren't in the data; check @NYCASP.

### Hydrants
`scripts/fetch_hydrants.py` pulls the hydrants of the same area from NYC DEP's citywide hydrants dataset (`5bgh-vtsn`). The map shows them when zoomed in, and the car card warns when the car is within 5 ft (`shared/car.ts`; NYC's actual rule is 15 ft, 5 ft is a deliberate choice). The `Hydrant data` workflow refreshes the file.

### The reminder
`worker/car.ts` keeps each car's spot (`spot:<key>`) and the phones that tapped its bell (`alerts:<key>`) in KV. The cron (`worker/cron.ts`) checks every car every minute and, from an hour before its move-by time, sends one Web Push notification to each of its phones, plus a Discord message if `DISCORD_WEBHOOK_URL` is set and the car is marked `discord`. If nothing gets through it retries the next minute. The cron reads the `cars` key instead of listing KV, because the free plan allows 1,000 lists a day and it runs 1,440 times.

---

## Repository layout

```
src/                 React app: the car map
shared/              code used by both sides: types, private links, street-cleaning rules, the car's size
worker/              Cloudflare Worker: Hono API (/api/car, /api/push/config, /api/health), the /c/<key>/ pages, push, cron
scripts/             add a car, street-cleaning and hydrant fetches, VAPID keys, KV setup
tests/               Vitest (unit + API tests with an in-memory KV)
public/              manifest, icons, service worker (push + offline shell)
```

Workflows: `deploy.yml` (check + deploy), `street-cleaning.yml` and `hydrants.yml` (data refreshes).

---

## Setup

Requirements: Node 22+, npm, a Cloudflare account (free plan works).

```bash
npm install
cp .dev.vars.example .dev.vars   # optional: VAPID keys, Discord webhook
npm run dev                      # http://localhost:5173 (KV is simulated locally; no login needed)
npm run add-car -- --local       # prints a link to open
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

## Adding a car

```bash
npm run add-car -- --name "Sam"    # needs `npx wrangler login`; the name only tells cars apart in KV
```

It prints the car's private link; send it to its owner only. To close a link, delete its entry from the `cars` key (Cloudflare dashboard → Storage & databases → KV → the `PARKING_KV` namespace).

---

## Using it

1. Open your private link on your phone → Share → **Add to Home Screen**. The first time, it asks where home is: drag the map under the pin and tap **This is home** (tap the house on the map to move it later).
2. Before you park, the sign at the top suggests the side near home that stays clean the longest. At the car, tap **I parked here** (or **Set it on the map instead** and drag the map under the pin). The app finds the block side and its street-cleaning schedule, and the sign shows **Move by** with a countdown; its border turns amber 30 minutes before and red once it's time. The bell asks for a phone alert an hour before. Wrong side? Tap "Parked on the … side?".
3. Later: the card at the bottom says how far the car is and how long the walk is; **Walk to car** opens Apple Maps walking directions. **Move pin** re-places it (or drag the pin), **Got my car** clears it.

### Notifications
Web Push uses VAPID with `aes128gcm` encryption, via `@block65/webcrypto-web-push`, which uses WebCrypto only. Payloads use the Declarative Web Push format, which iOS 18.4+ shows without waking the service worker. On iPhone, push only works for the **Home Screen app** on iOS 16.4+.

---

## Cost (personal use)

| Item | Usage | Cost |
|---|---|---|
| Workers (Free) | 100k requests/day included. A day of use is a few dozen API calls; the cron runs 1,440×/day and reads one KV key plus one per car unless a reminder is due. | $0 |
| Workers KV (Free) | 100k reads / 1k writes per day included. | $0 |
| Static assets | Not billed as Worker requests | $0 |

---

## Known limitations

- **Street-cleaning data** comes from DOT's sign database, which can lag the signs on the street, and holiday suspensions aren't in it.
- **Block-side matching** picks the nearest block face to the pin; at corners or with a rough GPS fix it can pick the wrong side, which is why the card offers "Parked on the … side?".
- **One car per link, one spot per car**, and anyone with the link can change it.
- **Only Washington Heights** has street-cleaning and hydrant data. Elsewhere the map and walking directions work, but there are no move-by times.
