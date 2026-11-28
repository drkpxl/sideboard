# Sideboard 2 plan

Status: phase 1 is built on the `v2` branch as a beta. Phases 2 to 5 are planned. Work happens on the `v2` branch. `main` stays the shipping 1.x add-on, because installed add-ons update from it.

## Goal

Sideboard 1 picks a screen by the clock and fills fixed tiles. Sideboard 2 decides what matters right now and shows that, large enough to read from across the room.

- Home Assistant stays the data and history layer.
- Hermes supplies the judgment: is this worth telling the household at this moment.
- The household corrects it with a tap, and it adjusts.

## Scope of 2.0

In: the SvelteKit rebuild, the four tiers, the Hermes editor, tap feedback, the nightly review.

Out, for a later version: voice questions, spoken answers, anything that needs the microphone. See "Later".

## Principles

1. **Home Assistant collects.** Sideboard builds no second data store. It reads states, history and long-term statistics from HA.
2. **Code handles safety.** A language model never decides whether a leak or carbon monoxide alarm shows.
3. **A model handles relevance.** What is notable, to these people, at this time.
4. **The model fills a schema.** It never writes HTML. The board validates every edition.
5. **The board works without Hermes.** With the Hermes side off or unreachable it behaves like 1.x.
6. **Nothing explains itself on screen.** Correction is a tap: yes or no, with an optional reason on no.
7. **Ambient first.** Taps only when someone wants to correct it. No scrolling text. One hero value, a few supporting ones.

## Four tiers

| Tier | Examples | Decided by | Behaviour |
|---|---|---|---|
| Emergency | water leak, carbon monoxide, smoke | code, fixed | Full-screen red, pulsing, with a repeating alarm until the sensor clears. A tap silences the sound and the red stays. Names the place: "Leak detected: basement". |
| Act now | radon high, indoor humidity high, house very cold, air quality bad, severe-weather warning, door or garage open at night, a safety sensor missing or silent | code, thresholds in config | Takes the hero. One chime. Stays until resolved. |
| Notable | a tracked stock moves, a calendar change, weather turning, a headline, a print finishing | Hermes editor | Takes the hero or a supporting slot for a set time, then steps down. |
| Ambient | outside temperature, wind and humidity, the next event | Hermes editor, with the 1.x logic as fallback | The default screen. Big. |

Rules for the top two tiers:

- The editor cannot suppress, delay or restyle them.
- They run inside the add-on, from HA state alone, with no dependency on Hermes.
- **Every configured safety entity is checked at startup and continuously.** An entity that does not exist, or is unavailable or unknown, is itself an Act now item. So is a numeric sensor (CO in ppm) that has reported nothing past a set age. Binary sensors are exempt from the age rule, because a healthy leak sensor only reports when it changes. A sensor the board cannot hear cannot alarm. This is the failure 1.x allowed: a renamed entity left the board watching nothing, with no sign on screen.
- Each safety sensor carries a place label in config ("basement", "garage"), because entity names often do not say where the device sits.
- The red pulse stays under three flashes per second (WCAG 2.3.1). Target is about one per second.

## Type size

Starting point is the signage rule of thumb, one inch of letter height per ten feet of viewing distance. Final sizes are set by eye: a sizing page puts the ambient layout on the tablet at a few scales, and a person standing where they normally stand picks the one that reads right. The chosen scale is a config value.

## Light client

The tablet is a low-memory device, so the server does the work and the tablet only paints.

- Every value, string and format comes from the server. So does the choice of screen and any layout variant. The page never derives data, measures text or picks a layout.
- The first paint is server-rendered with real data.
- The page hydrates, applies updates from one event stream, ticks a clock, scales the stage, and plays the chime and alarm. Nothing else.
- Animation is CSS only, on opacity and transform: a crossfade between screens, the emergency pulse, the hourly burn-in shift.
- No client libraries beyond Svelte. No chart or date library.
- Budgets, enforced by `scripts/verify.sh`: 100 KB of client JavaScript gzipped, 600 DOM nodes per screen.

## Architecture

```text
            Home Assistant: states, history, calendars, markets
               ^ reads                          ^ reads
               |                                |
   Sideboard add-on (on the HA host)   <--   Hermes side (any machine)
   - SvelteKit app, serves the board         - editor: writes an edition
   - Emergency and Act now tiers             - nightly review: edits the policy
   - 1.x logic as fallback
   - instance and feedback log
               |
               v  server-sent events
            Tablet (any WebView kiosk app)
```

**Direction rule.** The Hermes machine dials the add-on. Nothing on the Hermes machine listens on the LAN, and no Hermes credential leaves that machine. The add-on holds one narrow token that only lets the Hermes side publish editions and read feedback.

Add-on API for the Hermes side (token auth):

| Route | Purpose |
|---|---|
| `PUT /api/edition` | Publish the current edition |
| `GET /api/instances` | Delivered items, near misses and their feedback |

## The edition

An edition is one JSON document: an id, a generated time, an expiry, a layout, one hero, up to three supporting slots, and the list of items it carries. Each item has an id, a kind and the HA entities or sources behind it. It also lists a few near misses: items the editor considered and left off.

- Card kinds: conditions, countdown, agenda, market, headline, house, note.
- The add-on validates against a schema. Invalid or expired editions fall back to the deterministic screen.
- Every item delivered to the screen is logged as an instance: id, kind, source, slot (hero or supporting), day state, the values shown, time shown and time removed. That record is internal. It is what a later "no" gets traced to.

## What the editor reads

1. **Candidates from a notability pass (code).** For each watched entity: the current value against its own history. HA's recorder holds about two weeks of raw states. Long-term statistics hold hourly values beyond that. Markets use the day change, the day range and volume against average that the HA market sensors already expose.
2. **Home Assistant's own judgment.** Existing automations already encode what the household wanted to be told. The board reuses those signals where it can instead of keeping a second set of thresholds.
3. **Calendars.**
4. **Day state.** Derived from HA (phone focus mode, occupancy, presence, workday), with the clock as fallback: asleep, just up, heading out, home, away, back home, evening, winding down.
5. **Interests.** A plain text file the household edits.
6. **The world.** News gathered by Hermes a few times a day and filtered by the interests file. The bar is high: only what someone would call across the kitchen.
7. **Recent feedback and the policy file.**

The editor runs on a timer (every 10 to 15 minutes) and on events (a candidate crosses its bar, the day state changes). How it runs inside Hermes (a scheduled job, the API server, or both) is settled by the phase 0 spike.

## Feedback

Tap any item: **"Important right now?"** with two large buttons.

- **Yes:** one tap, done.
- **No:** seven reasons appear. Tap one, or walk away. After a few seconds with no tap it records a plain no.

Each reason turns one knob, and the instance log already holds the data that knob needs:

| Reason | What the review changes | Data it uses |
|---|---|---|
| Wrong time | When this kind of item shows | Time shown, day state |
| Not a big deal | Raises the bar for this kind | The size of the change that triggered it |
| Already knew | Stops repeating it | Earlier instances of the same item |
| Don't care | Drops the topic from interests | Kind and source |
| Wrong info | Flags the source. No change to judgment | The values shown |
| Too big | Keeps it, but as a small line, never the hero | The slot it had |
| Up too long | Shortens its time on screen | Time shown and removed |

Also:

- A recent list shows what was on screen earlier, so an item can be judged after it has gone.
- The same list shows a few near misses. Tapping one records "should have shown". Without this the board could only learn to say less.
- The household is one voter.
- A nightly Hermes job reads the day's instances and feedback and edits `policy.md`, which is tracked in git so every change can be read and reverted. This tunes instructions and bars. It does not train a model.
- Threshold changes to the Act now tier are proposed for a person to accept. They are never applied by the job.
- Before the editor gets the screen it runs in shadow mode, with a review page showing what it would have shown.

## Kiosk app

The reference install uses [Webview Kiosk](https://github.com/nktnet1/webview-kiosk). It can let a page play sound without a tap, which the alarm needs, it sets brightness, and it takes commands and settings over MQTT with Home Assistant discovery, so Home Assistant can dim the screen at night. Some lighter kiosk apps never allow sound without a tap: check with the `/probe` page.

There is no dependency on any one kiosk app or on paid features. Whichever app is used must:

1. Play audio without a tap, for the alarm and the chime.
2. Keep the screen on, and allow full brightness during an emergency.
3. Start on boot and return to the board.
4. Stay stable for days with an open event stream.

## Stack

- SvelteKit (Svelte 5), `adapter-node`, TypeScript.
- Prebuilt multi-arch images on GHCR from GitHub Actions, so the HA host pulls an image instead of building one.
- Add-on options stay compatible with 1.x where an option still exists.
- Plain HTTP on the LAN, as today. Nothing in 2.0 needs HTTPS.

```text
sideboard/    the add-on: SvelteKit app, Dockerfile, config.yaml
hermes/       the Hermes side: editor prompt, policy template, skill, job definitions
docs/
```

## Phases

| # | Phase | Done when |
|---|---|---|
| 0 | Spikes, throwaway | A probe page reports autoplay and screen-on behaviour on each kiosk app. The editor contract is scored on a week of real HA data across two or three models against hand-labelled picks. |
| 1 | Port | SvelteKit add-on at 1.x parity, plus the ambient layout sized by eye, and both code tiers including the entity check. Ships as a 2.0 beta with no Hermes requirement. |
| 2 | Editor in shadow | Notability pass and edition contract run for several days. The review page shows what would have been on screen. |
| 3 | Editor live, with feedback | Tap feedback on every instance, the recent list, near misses. |
| 4 | Nightly review | Policy edits land in git and can be reverted. |
| 5 | Release | Hermes side packaged, README rewritten, 2.0. |

## Later

**Voice.** Tap, speak, get an answer card and a spoken reply. Browsers expose the microphone only to pages loaded over HTTPS or from `localhost`, and the rule belongs to the WebView engine, so it applies to every kiosk app. The route when this comes back:

- A certificate for a name under a domain you control, issued by DNS-01. A DNS record points the name at the HA host's LAN address. HA's Let's Encrypt add-on writes the certificate to `/ssl` and the Sideboard add-on serves HTTPS on a second port. Nothing is exposed to the internet and nothing is installed on the tablet. The name itself becomes public, because certificates are logged publicly.
- Alternative: Tailscale on the tablet, whose `ts.net` names get certificates without owning a domain.
- Not chosen: self-signed certificates (Android apps ignore user-installed CAs unless the app opts in), a public tunnel, or the WebView flag that treats an HTTP origin as secure (documented for debug system builds only).
- Risk to test: some routers drop public DNS answers that resolve to private addresses.

## Open questions

1. Which model runs the editor, and whether it runs as a scheduled Hermes job or through the API server. Both decided by phase 0.
2. How the Hermes side is packaged for other people: a profile distribution, a skill, or both.
