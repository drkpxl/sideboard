# Sideboard 2 plan

Status: phase 1 (the port) is built on the `v2` branch. The redesign is next, then the add-on package, then the editor. Work happens on `v2`. `main` stays the shipping 1.x add-on, because installed add-ons update from it.

## Goal

Sideboard 1 picks a screen by the clock and fills fixed tiles. Sideboard 2 decides what matters right now and shows that, large enough to read from across the room.

- Home Assistant is the data and history layer.
- A language model supplies the judgment: is this worth telling the household at this moment.
- The household corrects it with a tap, and it adjusts.

Everything runs in one Home Assistant add-on. There is no second machine.

## Scope of 2.0

In: the SvelteKit rebuild, a new visual design, the four tiers, the editor, tap feedback, the nightly review.

Out, for a later version: voice questions, spoken answers, anything that needs the microphone. See "Later".

## Principles

1. **Home Assistant collects.** Sideboard builds no second data store. It reads states, history, calendars and feeds from HA.
2. **Code handles safety.** A language model never decides whether a leak or smoke alarm shows.
3. **A model handles relevance.** What is notable, to these people, at this time.
4. **The model fills a schema.** It never writes HTML and never touches the code. The add-on validates every answer.
5. **The board works without a model.** With no key set, or the model unreachable, it shows the clock-driven screens.
6. **Nothing explains itself on screen.** Correction is a tap: yes or no, with an optional reason on no.
7. **Ambient first.** Taps only when someone wants to correct it. No scrolling text. One hero value, a few supporting ones.
8. **One host.** The add-on does all of it. A user installs one thing and pastes one key.

## Four tiers

| Tier | Examples | Decided by | Behaviour |
|---|---|---|---|
| Emergency | water leak, carbon monoxide, smoke | code, fixed | Full-screen red, pulsing, with a repeating alarm until the sensor clears. A tap silences the sound and the red stays. Names the place: "Leak detected: basement". |
| Act now | radon high, indoor humidity high, house very cold, air quality bad, severe-weather warning, door or garage open at night, a safety sensor missing or silent, Home Assistant not answering | code, thresholds in config | Takes the hero. One chime. Stays until resolved. |
| Notable | a tracked stock moves, a calendar change, weather turning, a headline, a print finishing | the editor | Takes the hero or a supporting slot for a set time, then steps down. |
| Ambient | outside temperature, wind and humidity, the next event | the editor, with the clock-driven screens as fallback | The default screen. Big. |

Rules for the top two tiers:

- The editor cannot suppress, delay or restyle them.
- They run from HA state alone, with no model call.
- **Every configured safety entity is checked at startup and continuously.** An entity that does not exist, or is unavailable or unknown, is itself an Act now item. So is a numeric sensor (CO in ppm) that has reported nothing past a set age. Binary sensors are exempt from the age rule, because a healthy leak sensor only reports when it changes. A sensor the board cannot hear cannot alarm.
- Each safety sensor carries a place label in config ("basement", "garage"), because entity names often do not say where the device sits.
- The red pulse stays under three flashes per second (WCAG 2.3.1). Target is about one per second.

## Design

The 1.x look is retired. Version 2 keeps what 1.x shows and replaces how it looks. The target is mid-century modern done with restraint: material, proportion and type, not decoration.

- Three directions are drawn as real frames for every screen and state, then one is picked and built.
- Act now must be the first thing read on any screen without turning the board into a warning sign.
- The night screen stays dark enough for a hallway at 2 a.m.
- The design is built under the light client rules below. Nothing in it may need blur, filters or script-driven animation.

## Type size

Starting point is the signage rule of thumb, one inch of letter height per ten feet of viewing distance. Final sizes are set by eye: the `/size` page puts the ambient layout on the tablet at a few scales, and a person standing where they normally stand picks the one that reads right. The chosen scale is a config value.

## Light client

The tablet is a low-memory device, so the server does the work and the tablet only paints.

- Every value, string and format comes from the server. So does the choice of screen and any layout variant.
- The first paint is server-rendered with real data.
- The page hydrates, applies updates from one event stream, ticks a clock, scales the stage, and plays the chime and alarm. Nothing else.
- Animation is CSS only, on opacity and transform: a crossfade between screens, the emergency pulse, the hourly burn-in shift.
- No client libraries beyond Svelte. No chart or date library.
- Budgets, enforced by `scripts/verify.sh`: 100 KB of client JavaScript gzipped, 600 DOM nodes per screen.

## Architecture

```text
   Home Assistant: states, history, calendars, RSS feeds
            ^ reads (Supervisor token)
            |
   Sideboard add-on, one process on the HA host
   - serves the board, server-rendered, with one event stream
   - Emergency and Act now tiers, in code
   - clock-driven screens as the fallback
   - editor: a timer that makes one model call  ------>  model endpoint
   - nightly review: one more model call        ------>  (Ollama cloud, or any
   - logs, feedback and policy in its own folders         Ollama server you run)
            |
            v  server-sent events
   Tablet (any WebView kiosk app)
```

The only outbound connection besides Home Assistant is the model call. With no key set, there is none.

### Model settings

Three add-on options:

| Option | Meaning |
|---|---|
| `editor_url` | The chat endpoint. Default is Ollama's cloud. Any Ollama server on the network works, which keeps everything local. |
| `editor_api_key` | The key for that endpoint. Stored by Home Assistant with the add-on's options. Never logged. |
| `editor_model` | One pinned model name. The add-on never switches models by itself. |

A fourth option, `editor_mode`, is `off`, `shadow` or `live`. It ships as `off`.

Ollama's cloud does not enforce a JSON schema on the answer (a local Ollama server can). So the add-on does not rely on that anywhere: the schema goes into the prompt, the answer is parsed and validated in code, one retry is allowed, and anything still invalid is dropped in favour of the fallback.

### Where files live

An add-on cannot change its own code: the image is replaced on every update. It has two folders that survive updates and are included in its backup.

| Folder | Holds | Who edits it |
|---|---|---|
| `/data` | The instance log, the feedback log, the last editions | The add-on only |
| `/config` (shown in Home Assistant as `addon_configs/<repo>_sideboard`) | `interests.md`, `policy.md`, dated copies of earlier policies, `proposals.md` | The household, with Home Assistant's file editor, and the nightly review |

So the loop that improves the board edits text the model reads. It never edits code, and every change it makes is a file a person can open, read and put back.

## The edition

An edition is one JSON document: an id, a generated time, an expiry, one hero, up to three supporting slots, and the list of items it carries. Each item has an id, a kind and the HA entities or feeds behind it. It also lists a few near misses: items the editor considered and left off.

- Card kinds: conditions, countdown, agenda, market, headline, house, note.
- The add-on validates against a schema. Invalid or expired editions fall back to the clock-driven screen.
- Every item delivered to the screen is logged as an instance: id, kind, source, slot (hero or supporting), day state, the values shown, time shown and time removed. That record is what a later "no" gets traced to.

## What the editor reads

The editor is a timer in the add-on. It runs every 15 minutes, and sooner when a candidate crosses its bar or the day state changes. When nothing it would send has changed since the last run, it skips the call.

1. **Candidates from a notability pass (code).** For each watched entity: the current value against its own history. HA's recorder holds about two weeks of raw states. Long-term statistics hold hourly values beyond that.
2. **Calendars.**
3. **Headlines from Home Assistant's feeds.** The user adds RSS feeds in Home Assistant (the feedreader integration) and lists those entities in the add-on's options. The add-on fetches nothing from the web itself. The bar is high: only what someone would call across the kitchen.
4. **Day state.** Derived from HA (occupancy, presence, workday), with the clock as fallback: asleep, just up, heading out, home, away, back home, evening, winding down.
5. **Interests.** `interests.md`, a plain text file the household edits.
6. **Recent feedback and `policy.md`.**

What leaves the house on each call: the candidate values with their friendly names, calendar titles and times, headline titles, the interests file and the policy file. No token, no address, no entity id that is not needed. A user who does not want that points `editor_url` at a local server.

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
- **The nightly review** is a second timer in the add-on. Once a night it sends the day's instances, the feedback and the current `policy.md` to the same model and gets a new policy back. The add-on checks the answer (size limit, required sections present), keeps the old file as a dated copy, and writes the new one. This tunes instructions and bars. It does not train a model.
- Threshold changes to the Act now tier are written to `proposals.md` for a person to accept. They are never applied by the review.
- **Shadow mode comes first.** With `editor_mode: shadow` the editor runs and logs, the board does not change, and a `/review` page shows what it would have shown beside what was on screen.

## Kiosk app

The reference install uses [Webview Kiosk](https://github.com/nktnet1/webview-kiosk). It can let a page play sound without a tap, which the alarm needs, it sets brightness, and it takes commands and settings over MQTT with Home Assistant discovery, so Home Assistant can dim the screen at night. Some lighter kiosk apps never allow sound without a tap: check with the `/probe` page.

There is no dependency on any one kiosk app or on paid features. Whichever app is used must:

1. Play audio without a tap, for the alarm and the chime.
2. Keep the screen on, and allow full brightness during an emergency.
3. Start on boot and return to the board.
4. Stay stable for days with an open event stream.

## Stack

- SvelteKit (Svelte 5), `adapter-node`, TypeScript. One process.
- Prebuilt multi-arch images on GHCR from GitHub Actions, so the HA host pulls an image instead of building one.
- The beta installs beside 1.x under its own slug and port, so the tablet can be pointed at either.
- Add-on options stay compatible with 1.x where an option still exists.
- Plain HTTP on the LAN, as today. Nothing in 2.0 needs HTTPS.
- Development runs the same app on any machine with a Home Assistant URL and a long-lived token. Nothing in production depends on that machine.

```text
sideboard/    the add-on: SvelteKit app, Dockerfile, config.yaml
scripts/      the checks that define done
```

## Phases

| # | Phase | Done when |
|---|---|---|
| 1 | Port | Done. SvelteKit app showing what 1.x shows, plus the ambient screen, both code tiers with the entity check, offline handling, `/size` and `/probe`. Proven by `scripts/verify.sh` and on the tablet. |
| 2 | Design | One of three drawn directions is picked and built on every screen and state. Checked on the tablet. |
| 3 | Add-on package | The image builds, the beta installs beside 1.x on Home Assistant, and the tablet runs from it for a few days. No model yet. |
| 4 | Editor in shadow | The notability pass and one model call run for several days. `/review` shows what would have been on screen. The pinned model is chosen from that. |
| 5 | Editor live, with feedback | Tap feedback on every instance, the recent list, near misses. |
| 6 | Nightly review | Policy edits land as dated files and can be put back. |
| 7 | Release | README rewritten, 2.0 on `main`. |

## Later

**Voice.** Tap, speak, get an answer card and a spoken reply. Browsers expose the microphone only to pages loaded over HTTPS or from `localhost`, and the rule belongs to the WebView engine, so it applies to every kiosk app. The route when this comes back:

- A certificate for a name under a domain you control, issued by DNS-01. A DNS record points the name at the HA host's LAN address. HA's Let's Encrypt add-on writes the certificate to `/ssl` and the Sideboard add-on serves HTTPS on a second port. Nothing is exposed to the internet and nothing is installed on the tablet. The name itself becomes public, because certificates are logged publicly.
- Alternative: Tailscale on the tablet, whose `ts.net` names get certificates without owning a domain.
- Not chosen: self-signed certificates (Android apps ignore user-installed CAs unless the app opts in), a public tunnel, or the WebView flag that treats an HTTP origin as secure (documented for debug system builds only).
- Risk to test: some routers drop public DNS answers that resolve to private addresses.

## Open questions

1. Which model to pin. Decided in phase 4, by running two or three against the same days in shadow mode.
2. Whether the bird card from 1.x stays in the code. It is off wherever no sensor is configured.
