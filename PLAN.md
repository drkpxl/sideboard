# Sideboard 2 plan

Status: planning. Nothing in this document is built yet. Work happens on the `v2` branch. `main` stays the shipping 1.x add-on, because installed add-ons update from it.

## Goal

Sideboard 1 picks a screen by the clock and fills fixed tiles. Sideboard 2 decides what matters right now and shows that, large enough to read from 20 feet.

- Home Assistant stays the data and history layer.
- Hermes supplies the judgment: is this worth telling the household at this moment.
- The household corrects it with a yes or a no, and it adjusts.

## Principles

1. **Home Assistant collects.** Sideboard builds no second data store. It reads states, history and long-term statistics from HA.
2. **Code handles safety.** A language model never decides whether a leak or carbon monoxide alarm shows.
3. **A model handles relevance.** What is notable, to these people, at this time.
4. **The model fills a schema.** It never writes HTML. The board validates every edition.
5. **The board works without Hermes.** With the Hermes side off or unreachable it behaves like 1.x.
6. **Nothing explains itself on screen.** Correction is yes or no, with a reason only on no.
7. **No scrolling text.** One hero value, a few supporting ones.

## Four tiers

| Tier | Examples | Decided by | Behaviour |
|---|---|---|---|
| Emergency | water leak, carbon monoxide, smoke | code, fixed | Full-screen red, pulsing, with a repeating alarm until the sensor clears. A tap silences the sound and the red stays. Names the place: "Leak detected: basement". |
| Act now | radon high, indoor humidity high, house very cold, air quality bad, severe-weather warning, door or garage open at night, a safety sensor gone silent | code, thresholds in config | Takes the hero. One chime. Stays until resolved. |
| Notable | a tracked stock moves, a calendar change, weather turning, a headline, a print finishing | Hermes editor | Takes the hero or a supporting slot for a set time, then steps down. |
| Ambient | outside temperature, wind and humidity, the next event | Hermes editor, with the 1.x logic as fallback | The default screen. Big. |

Rules for the top two tiers:

- The editor cannot suppress, delay or restyle them.
- They run inside the add-on, from HA state alone, with no dependency on Hermes or the network beyond HA.
- A leak, smoke or CO sensor that is unavailable, unknown or silent past a set age is itself an Act now item. A dead sensor cannot alarm.
- The red pulse stays under three flashes per second (WCAG 2.3.1). Target is about one per second.

## Type size

Rule of thumb for signage: one inch of letter height per ten feet of viewing distance. A 10 inch tablet at 1280 by 800 CSS pixels has room for one hero value readable at 20 feet (about two inches tall, roughly half the screen height) and about three supporting values readable at 10 feet. Layouts are designed to that budget.

## Architecture

```text
            Home Assistant: states, history, calendars, markets
               ^ reads                          ^ reads
               |                                |
   Sideboard add-on (on the HA host)   <--   Hermes side (any machine)
   - SvelteKit app, serves the board         - editor: writes an edition
   - Emergency and Act now tiers             - connector: dials the add-on
   - 1.x logic as fallback                   - voice: speech to text, agent, answer
   - feedback log                            - nightly review: edits the policy
               |
               v  server-sent events
            Tablet (any WebView kiosk app)
```

**Direction rule.** The Hermes machine dials the add-on. Nothing on the Hermes machine listens on the LAN. The Hermes API server can run tools, so it stays on loopback and its key never leaves that machine. The add-on holds one narrow token that only lets a connector post editions and pick up requests.

Add-on API for the connector (token auth):

| Route | Purpose |
|---|---|
| `PUT /api/edition` | Publish the current edition |
| `GET /api/connector/events` | Stream of voice requests and feedback, held open by the connector |
| `POST /api/voice/:id/answer` | Return the answer to a voice request |
| `GET /api/instances` | Delivered items and their feedback, for the nightly review |

## The edition

An edition is one JSON document: an id, a generated time, an expiry, a layout, one hero, up to three supporting slots, and the list of items it carries. Each item has an id, a kind and the HA entities or sources behind it.

- Card kinds: conditions, countdown, agenda, market, headline, house, note.
- The add-on validates against a schema. Invalid or expired editions fall back to the deterministic screen.
- Every item delivered to the screen is logged as an instance: id, time shown, time removed, and the data behind it. That record is internal. It is what a later "no" gets traced to.

## What the editor reads

1. **Candidates from a notability pass (code).** For each watched entity: the current value against its own history. HA's recorder holds about two weeks of raw states. Long-term statistics hold hourly values beyond that. Markets use the change, the day range and volume against average that the HA market sensors already expose.
2. **Home Assistant's own judgment.** Existing automations and persistent notifications already encode what the household wanted to be told. The board reuses those signals where it can instead of keeping a second set of thresholds.
3. **Calendars.**
4. **Day state.** Derived from HA (phone focus mode, occupancy, presence, workday), with the clock as fallback: asleep, just up, heading out, home, away, back home, evening, winding down.
5. **Interests.** A plain text file the household edits.
6. **The world.** News gathered by Hermes a few times a day and filtered by the interests file. The bar is high: only what someone would call across the kitchen.
7. **Recent feedback and the policy file.**

The editor runs on a timer (every 10 to 15 minutes) and on events (a candidate crosses its bar, the day state changes).

## Feedback

- Long-press anything: "Was this important?" Yes or No.
- On No, pick a reason (wrong time, not notable, wrong information, already knew, not interested) or say it.
- A recent list shows what was on screen earlier, so an item can be judged after it has gone.
- A voice question counts as a miss: the board should have been showing it.
- The household is one voter.
- A nightly Hermes job reads the day's instances and feedback and edits `policy.md`, which is tracked in git so every change can be read and reverted. This tunes instructions and bars. It does not train a model.
- Threshold changes to the Act now tier are proposed for a person to accept. They are never applied by the job.
- Before the editor gets the screen it runs in shadow mode, with a review page showing what it would have shown.

## Voice

Tap, speak, release. The page records with MediaRecorder and posts the audio to the add-on. The connector picks it up, transcribes it with the speech-to-text Hermes is configured for, asks the `sideboard` Hermes profile, and returns an answer card plus spoken audio that the page plays.

- First version answers questions only. It takes no actions on the house.
- The `sideboard` profile has a restricted toolset: read Home Assistant, search the web. No terminal.
- Requires a secure context. See below.

## HTTPS

Browsers expose the microphone only to pages loaded over HTTPS or from `localhost`. The rule belongs to the WebView engine, so it applies to every kiosk app.

| Route | Use | Notes |
|---|---|---|
| `adb reverse` to `localhost` | Development | Over USB. No certificate needed. |
| Certificate for a name under a domain you control, issued by DNS-01 | Production, recommended | A DNS record points the name at the HA host's LAN address. HA's Let's Encrypt add-on writes the certificate to `/ssl`. The Sideboard add-on serves HTTPS on a second port. The plain HTTP port stays. Nothing is exposed to the internet and nothing is installed on the tablet. |
| Tailscale on the tablet | Production, alternative | The `ts.net` name gets a real certificate without owning a domain. Needs the VPN to stay up on the tablet. |

Not chosen:

- Self-signed or private CA: the tablet must be taught to trust it, and Android apps ignore user-installed CAs unless the app opts in.
- Public tunnel: puts a kitchen screen and microphone on a public hostname and needs the internet to show a LAN page.
- WebView flag to treat an HTTP origin as secure: Chromium documents it for debug system builds only.

Risk to test: some routers drop public DNS answers that resolve to private addresses (rebind protection).

## Kiosk app

No dependency on any one kiosk app or on paid features. Whichever app is used must:

1. Grant the microphone to the page.
2. Play audio without a tap, for the alarm and spoken answers.
3. Keep the screen on, and allow full brightness during an emergency.
4. Start on boot and return to the board.
5. Stay stable for days with an open event stream.

## Stack

- SvelteKit (Svelte 5), `adapter-node`, TypeScript.
- Prebuilt multi-arch images on GHCR from GitHub Actions, so the HA host pulls an image instead of building one.
- Add-on options stay compatible with 1.x where an option still exists.

```text
sideboard/    the add-on: SvelteKit app, Dockerfile, config.yaml
hermes/       the Hermes side: connector, editor prompt, policy template, skill, job definitions
docs/
```

## Phases

| # | Phase | Done when |
|---|---|---|
| 0 | Spikes, throwaway | A probe page reports secure context, microphone, autoplay and wake on each kiosk app. One HTTPS route works end to end on the tablet. The editor contract is scored on a week of real HA data across two or three models against hand-labelled picks. |
| 1 | Port | SvelteKit add-on at 1.x parity, plus the 20-foot ambient layout and both code tiers including the silent-sensor check. Ships as a 2.0 beta with no Hermes requirement. |
| 2 | Editor in shadow | Connector, notability pass and edition contract run for several days. The review page shows what would have been on screen. |
| 3 | Editor live, with feedback | Yes and No on every instance, the recent list, reasons captured. |
| 4 | Voice | Tap to talk works on the tablet over HTTPS. |
| 5 | Nightly review | Policy edits land in git and can be reverted. |
| 6 | Release | Hermes side packaged, README rewritten, 2.0. |

## Open questions

1. Which HTTPS route for production: a domain name or Tailscale on the tablet.
2. Which kiosk app, from the five requirements above.
3. Which model runs the editor. Decided by the phase 0 scoring.
4. How the Hermes side is packaged for other people: a profile distribution, a skill, or both.
