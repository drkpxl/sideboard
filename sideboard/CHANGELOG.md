# Changelog

## 3.2.0

- **Any number of agenda calendars.** New option `calendars` is a list of `calendar.*` entities merged into today and tomorrow beside `family_calendar`, each event tagged with its own calendar. `family_calendar` keeps working as the main calendar and is never fetched twice if it also appears in the list. A calendar that fails to load is skipped; the others still paint. This replaces the 3.1.0 `school_lunch_calendar` option: move its value into `calendars`.

## 3.1.0

- **A second calendar: school lunch.** Option `school_lunch_calendar` (replaced in 3.2.0 by the `calendars` list) (a `calendar.*` entity, for example Emmie's lunch Local Calendar). Its events for today and tomorrow are merged into the agenda the model sees, tagged with their own calendar. It is optional: if it is empty, or Home Assistant cannot return it, the family calendar paints exactly as before.

## 3.0.5

- **Exact countdowns in code.** `digest.next_event` now includes `in_minutes`, `in_text` (e.g. `in 4 hours`), and full AM/PM local clock strings (`4:00 PM`, `11:55 AM`) so the model never miscalculates how far away an event is.

## 3.0.4

- **Fixed-grid Sign architecture (zero overflow, zero hidden labels).** Replaced the flex-wrap layout with a strict 1920×1200 CSS Grid (`header / main / 1-row stats / footer`). The main stage splits into Hero + right-side Focus (next event, headline, or house alert) to use the full widescreen canvas cleanly without leaving empty space or wrapping stats off the bottom. Labels sit above every value (hero, focus, and all 1–3 bottom stats) and are required by the validator.
- **Deterministic digest filtering.** Explicit local `day_of_week`, `is_weekend`, and `is_workday`. Stock markets are excluded from both `markets` and `entities` on weekends, holidays, and whenever closed with a stale tick. Noisy float states are rounded; closed doors, idle appliances, weekend work commutes, water-pipe temperatures, and uint32 power-meter wrap glitches are filtered out before the model sees them.
- **Strict bounding-box QA.** Added `test/sign-qa.mjs` verifying viewport containment, zero pairwise overlap, single-row stats, and zero horizontal clipping across 1280×657 and 1280×800 viewports.

## 3.0.3

- **Fits the fixed tablet.** The validator caps heads at what fits the 1280x657 wall: hero 12 characters, stat 20, line 40. The prompt tells the model the display size and that longer heads overflow. CSS clips anything that still wraps (hero and sub max-height, stat nowrap), so the wall never scrolls past the tablet edge.

## 3.0.2

- **The model picks how full the wall is.** Every answer carries `fill`: "full" makes the hero dominate the whole height (560px), "roomy" leaves air around it, "tight" packs smaller when there is a lot to show. The client sizes all type from it.

## 3.0.1

- **Light mode is daytime.** The board is paper white from 15 minutes after sunrise until 15 minutes before sunset, and dark outside that window. When the sun is already up, today's sunrise comes from `next_rising` shifted a day back (the entity reports tomorrow's).
- **Bigger type everywhere.** The hero is 340px, stat values 150px, labels 44px, the sub 88px, the footer and clock 40-96px. Nothing on the wall is small.
- **The validator rejects a bare time** like "4:00" as a stat or line head with no sub or label, so a time always carries what it is for.

## 3.0.0

- **The board is LLM-first.** The calm screen is composed by one pinned model (`llm_model`, default glm-5.3-flash) against an Ollama chat endpoint (`llm_url`, default https://ollama.com/api/chat) with a key in `llm_api_key`. Every `llm_interval_min` (default 15) the add-on sends the model a digest of the entities in `llm_entities` (52 by default), the family calendars, the daily forecast and the configured news feeds, plus the free-text `llm_context`. The model answers with 1 to 5 cards, at most one a hero word or number, plus a short footer. The answer is validated in code before it paints; the key is scrubbed from every error.
- **New: the Sign screen.** Dark, one giant hero word or number with a short sub and a stat row, sized for reading across the kitchen. The model picks which entity is the hero each refresh. The night screen is unchanged.
- **Safety stays in code.** Leak, carbon monoxide, smoke, severe weather and Home Assistant down are still computed by the tier code and still cover the screen; the model never votes on them.
- **A failed model call shows an explicit state.** The screen reads MODEL / not answering with the scrubbed error, and the last good composition stays underneath.
- **New options:** `llm_entities`, `llm_url`, `llm_api_key`, `llm_model`, `llm_interval_min`, `llm_timeout_s`, `llm_context`. A blank `llm_api_key` or `llm_url` or `llm_model` turns the model off and the board shows the WAKING state. A 1.1.0 options file still loads (the model is off until the keys are set).
- **The image now builds the SvelteKit app** (two-stage Dockerfile: pnpm build, then Node 22 on the Home Assistant base image with full ICU).

## 2.0.0-beta.1

A beta on the `v2` branch, not a release. Nothing here is published to the add-on store yet.

- **Rewritten as a SvelteKit app with a light client.** The server renders every screen, formats every value and chooses the screen and layout. The tablet only paints: it hydrates the server-rendered page, applies updates from one event stream, ticks the clock and countdown every 15 seconds, scales the stage and plays the sounds. The page is never empty, including while loading or after an error. The 1.x viewmodel keys are unchanged.
- **New: ambient screen.** The daytime screen shows the outside temperature as large as the stage allows, with wind and humidity as supporting values and the next calendar event as one line.
- **New: Emergency tier.** A water leak, carbon monoxide or smoke covers every screen in red with a slow pulse (one cycle per second or slower), one very large line per emergency and a repeating alarm. A tap silences the sound and leaves the red, and a new emergency sounds again.
- **New: Act now tier.** Radon, air quality, weather warnings, high indoor humidity, low indoor temperature, an open door at night and sensor problems take the main area of the current screen, up to `max_alerts` lines with a "+N more" line, with one chime per new item. It replaces the 1.x alert band.
- **New: offline state.** The board now says when Home Assistant stops answering: after three failed polls in a row (about a minute), or when Home Assistant is not configured, Act now shows "Home Assistant not answering" as its first line, with the time of the last good reading when there was one, until one poll works again. When the tablet has had no update from the server for 90 seconds, the main area shows "No connection to the Sideboard server" with one chime until updates return, and the page reconnects by itself. The outside temperature on the v2 screens comes from `outdoor_temp_entity` first, and the v2 screens use copies of the 1.x sentences that have no dashes.
- **New: sensor health.** Every leak, carbon monoxide and smoke sensor is checked for missing, offline (`unavailable` or `unknown`) and silent. Silence applies to numeric sensors only, because a healthy leak sensor reports only on change.
- **New: place labels.** `sensor_places` maps a sensor to a place, so a line reads "Leak detected: garage" instead of the entity name.
- **New: `ui_scale` and `/size`.** `ui_scale` (0.6 to 1.4, default 1) multiplies type on the ambient and tier screens. The `/size` page shows the ambient screen at one scale at a time: tap the right half to step up by 0.1 and the left half to step down, then copy the number into `ui_scale`. `/size?scale=0.6` to `/size?scale=1.4` starts at that scale.
- **New: `/probe`.** Reports the user agent and WebView version, viewport and pixel ratio, secure context, whether audio started without a tap, Wake Lock support, whether browser storage works and how long the event stream has stayed open.
- **New: forcing parameters.** `?screen=morning|evening|night|ambient`. `?emergency=demo` shows two emergency lines and `?emergency=demoN` shows N, from 1 to 8. `?actnow=demo` shows two Act now lines and `?actnow=demoN` shows N, from 1 to 6. `?alert=demo` is the 1.x spelling and shows one Act now line, and `?alert=demoN` shows N, from 1 to 6. A demo replaces only the tier it names and the other tier stays live. The emergency demo sounds the alarm.
- **New options, all optional:** `indoor_humidity_entity`, `outdoor_temp_entity`, `outdoor_humidity_entity`, `outdoor_wind_entity`, `smoke_sensors`, `sensor_places`, `indoor_humidity_high`, `indoor_temp_low`, `sensor_silent_hours` and `ui_scale`. `indoor_temp_low` is compared with the sensor's own reading in Home Assistant's temperature unit and has no default, so the check is off until you set it (55 for Fahrenheit, 13 for Celsius). `indoor_humidity_high` defaults to 60, `sensor_silent_hours` to 6 and `ui_scale` to 1. A blank threshold turns its check off. A 1.1.0 options file still loads.
- **Changed: `day_shows` now accepts `ambient`, and `ambient` is the default for new installs.** An install upgraded from 1.1.0 keeps the `day_shows` value it had saved.
- **Not in this beta:** the add-on container packaging (`Dockerfile` and `build.yaml`) is not updated for the new app yet, and the `version` in `config.yaml` is unchanged.

## 1.1.0

- **The alert band now stacks.** Every active alert gets its own line instead of only the most severe one showing. The band trades type size for rows and caps at `max_alerts` (default 3), with a "+N more" line beyond that; the screen below it shrinks to fit rather than clipping. The chime still sounds once per genuinely new alert, not on every redraw.
- **New: carbon monoxide alerts.** Point `co_sensors` at any ppm sensors; they band above everything else at `co_alert_ppm` (default 9).
- **New: radon alerts.** Set `radon_sensor` to an Airthings-style sensor. Reads pCi/L or Bq/m³ and alerts at `radon_alert_pci_l` (default 4, the EPA action level).
- **New: closed-up check.** List `door_sensors` and `garage_doors` to get "All doors closed" on the night screen, or the names of whatever is still open. An open door also becomes the first line of the evening prep block.
- **The evening prep box is now "Before bed", and only carries things to actually do** — an open door, bins going out, rain tomorrow. It used to repeat tomorrow's first calendar event, which is already printed directly above it. On a night with nothing to do, the box shows the latest bird instead of a restatement.
- **New: BirdNET-Go detections.** Set `birdnet_sensor` to show the last bird heard under a "Latest bird" heading — photo, name, time and source — large on the night screen, and small at the bottom right of the morning screen. Detections older than `bird_max_age_hours` (default 12) are hidden.
- **New: optional commute time.** Set `commute_sensor` to a Waze/Google travel-time sensor to show it at the bottom left of the morning screen, behind whatever `mdi:` icon that entity already carries in Home Assistant. Gate it with `workday_sensor` and `commute_presence` so it only appears on a workday when that person is home. A bins reminder takes that spot when there is one. Off unless configured.
- **The evening totals bar is gone.** It repeated the power and water figures printed in the charts directly above it. Gas — the one number that was only there — moved up into the usage card as "Gas today".
- Fixed: the evening screen overflowed whenever the alert band was showing — the tomorrow card overlapped the power chart. It now shrinks to fit like the morning screen does.
- Display names now drop repeated words, so "Side Door Door" reads "Side Door" without renaming anything in Home Assistant.

## 1.0.3

- **Fixed: display cropped on Fire tablets and other kiosk WebViews.** The screen now scales to the smallest truly-visible viewport (layout, visual, or window), re-fits continuously, and locks page zoom.
- Devices with a different aspect ratio than 16:10 now letterbox in the screen's own background color instead of black bars.

## 1.0.2

- **Fixed: add-on exited at startup with "No auth available".** The base image's s6-overlay scrubs the container environment before running the server; `S6_KEEP_ENV=1` keeps the Supervisor token visible.
- Auth now also accepts the older `HASSIO_TOKEN` name, and logs the available environment variable names (never values) if no token is found.

## 1.0.1

- **Fixed: install failed on aarch64 (and any non-amd64) machines.** Added `build.yaml` mapping each architecture to its Home Assistant base image — the Supervisor does not inject `BUILD_FROM` on its own.
- Added the store icon and logo.

## 1.0.0

- Initial release: morning / evening / night screens, alert band with chime, calendar countdown and agenda, weather advice sentences, hourly power/water bars with live kW, gas day total, bins reminders, NWS warnings (entity or direct), English/Spanish with auto-detection from Home Assistant, unit-aware display, Supervisor-proxy auth (no token configuration).
