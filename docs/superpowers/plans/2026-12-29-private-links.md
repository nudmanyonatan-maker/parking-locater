# Private links Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Each car lives behind its own private link, with its own spot, home and alerts.

**Architecture:** The page URL `/c/<key>/` carries the key; the client sends it as an `X-Car-Key` header to `/api/car/*`. KV holds an index of cars (`cars`) plus `spot:<key>`, `home:<key>`, `alerts:<key>`. The page and manifest under `/c/<key>/` are the same static files as `/`; relative manifest URLs make the installed app start at its own link.

**Tech Stack:** Cloudflare Worker (Hono), KV, React 19, MapLibre, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-29-private-links-design.md`

## Global Constraints
- Key: 22 characters of base64url (`/^[A-Za-z0-9_-]{22}$/`). Never written to the repo or CI output.
- KV `list` is never called.
- Copy: "Check the signs", "Where's home?", "This is home".

## Review Focus
- A browser that turned alerts on for car A opens car B's link: B must not get A's phone, and turning B's alerts off must not silence A.
- The load fails (offline, server error): no "Where's home?", no "I parked here"; offer "Try again".
- A link pasted without its last slash: still opens, and still installs with the right start page.
- A block whose signs we can't read: "Check the signs".
- One car's reminder throws: the other car's still goes out.

## Task 1: Server
**Files:** create `worker/routes/car.ts`, `worker/pages.ts`; delete `worker/routes/spot.ts`; modify `worker/car.ts`, `worker/cron.ts`, `worker/index.ts`, `worker/validation.ts`, `worker/routes/health.ts`, `shared/types.ts`, `wrangler.jsonc`; create `scripts/add-car.mjs`. Tests: `tests/car.test.ts`, `tests/api.test.ts`, `tests/pages.test.ts`.

**Produces:**
- `interface CarEntry { key: string; name?: string; discord?: boolean }`, KV `cars: CarEntry[]`
- `findCar(env, key: string | undefined): Promise<CarEntry | null>`, `getCars(env)`
- `getSpot/putSpot/deleteSpot/getHome/putHome/addAlertSub/removeAlertSub(env, key, …)`
- `runReminderCheck(env, car: CarEntry, now)`, `runAllReminders(env, now)`
- `CarState { home: LatLng | null; spot: CarSpot | null }`
- `GET /api/car`, `PUT /api/car/home`, `PUT|DELETE /api/car/spot`, `POST|DELETE /api/car/alerts`; missing or unknown key: 404 `unknown_car`
- `/c/<key>` redirects to `/c/<key>/`; `/c/<key>/manifest.webmanifest` and `/c/<key>/` serve the static files, `X-Robots-Tag: noindex`

- [ ] Tests: two cars never see each other's spot, home or alerts; no key, bad key and unknown key are 404; old `/api/spot` is 404; the reminder's `path` is `/c/<key>/`; Discord only for a car with `discord: true`; one car's failure doesn't stop the next; page redirect, manifest, noindex.
- [ ] Run, see them fail; implement; run, see them pass; commit.

## Task 2: App
**Files:** create `src/lib/carLink.ts`, `src/hooks/useCar.ts`, `src/pages/PlainPage.tsx`, `src/pages/plain-page.css`; delete `src/hooks/useSpot.ts`; modify `src/App.tsx`, `src/lib/api.ts`, `src/lib/car.ts`, `src/lib/carAlerts.ts`, `src/components/CarMap.tsx`, `src/pages/MapScreen.tsx`, `src/pages/map-screen.css`, `index.html`, `public/manifest.webmanifest`. Tests: `tests/car-link.test.ts`, `tests/car-alerts.test.ts`, `tests/car-ui.test.ts`.

**Produces:** `carKeyFrom(pathname): string | null`; `carApi(key)` with `load/saveHome/saveSpot/clearSpot/alertsOn/alertsOff`; `useCar(key)` with `status: 'loading' | 'ready' | 'unknown' | 'error'`; `noCleaningText(cleaning): string`.

- [ ] Tests: key parsing with and without the last slash; the alerts cases in Review Focus; the "no data" and "can't read" wording.
- [ ] Run, see them fail; implement; run, see them pass; commit.

## Task 3: Neighbourhood data, address out
**Files:** `scripts/fetch_*.py`, `src/data/*.json`, both data workflows, `README.md`, `package.json`, tests; delete the map-preview workflow and script (they would need a private link as a public input); retake `docs/screenshots`.

- [ ] Fetch around the neighbourhood centre with a wider radius; every block the app covers today is still covered with the same rules (script check); commit.
- [ ] No home address or home coordinates outside the old June documents and git history; commit.

## Task 4: Prove it and ship it
- [ ] `npm run check`; phone-size browser run of: first open, set home, park, two links side by side, bad link, plain address, offline, install manifest.
- [ ] Fresh-eyes review of the whole diff.
- [ ] Copy the existing spot, home and phones to a new key; deploy; check live; merge to `main`.
