# Private links: one app, a car per link

## Why
Two people who each have a car, parking in the same neighbourhood, want to use the app without seeing or overwriting each other's car. Today the app holds one spot that anyone with the address can read, move or delete.

## What it does
- **A link per car:** `/c/<key>/`. The key is random (128 bits) and is the only credential: whoever has the link can see and change that car. Each car has its own spot, home and alerts.
- **First open:** with no home saved, the app asks for it: drag the map under the pin, "This is home". Tap the house on the map to move it later.
- **Home Screen:** adding the page to the Home Screen opens that link again. A reminder opens the link of the car it is about.
- **The plain address** shows no car, only "open your own link". The exception (added after launch, at the owner's request): a phone already signed up for a car's alerts goes straight to that car, so the old Home Screen icon keeps working. A link the server doesn't know says so.
- **The existing car** moves to a link of its own with its spot, home and signed-up phones.
- **No data, no promise:** where there is no usable street-cleaning sign the app says "Check the signs", never "No street cleaning".
- **No home address in the app:** home is stored with the link. Bundled street data is centred on the neighbourhood, not on anyone's home, and covers more of it.

## Not doing
Accounts, sign-in, invites from inside the app, several cars per link, data outside the neighbourhood.

## Must not happen
- One car's spot, home or alerts reaching another link, including on a phone or computer that has opened both.
- A failed load looking like "no car" or "no home", so that a tap overwrites what is saved.
- Links in the repo, CI output or workflow inputs (the repo is public).

## Constraints
Cloudflare free plan: KV `list` is limited to 1,000 calls a day and the cron runs 1,440 times, so cars are kept in one index key, not listed.

## Approaches
1. **One app, a private link each (picked).** One thing to maintain; every fix reaches both.
2. **A second deployment for the other person.** Fully separate, but every change is made twice and home is built in per copy.

## Left to the builder
Storage layout, how the key travels to the API, wording beyond the above.
