# Changelog

## 2.0.0-beta.8

- **New: the editor, version one.** Off by default (`editor_mode`: `off`, `shadow` or `live`). On a timer (`editor_minutes`, 15 by default, 5 to 120) the add-on gathers weather, calendar, headline and house candidates in code, sends them with the household's `interests.md` and `policy.md` to one pinned Ollama model (`editor_model`, `editor_url`, `editor_api_key`), checks the JSON answer in code (ids, 60 characters, one line, no link, no dash, not a line the board already shows, 15 to 240 minutes) and logs every run to `editions.jsonl`. `shadow` only logs. `live` also puts the one line in the viewmodel as `layout.notable` while it has not expired, Home Assistant is answering and no Emergency is showing: nothing paints it yet. The model never decides, delays or rewrites an Emergency or an Act now line. `news_feeds` names the entities that carry headlines (a feedreader event or a sensor with a `titles` list): your own NPR feedreader is the intended source. `/review` shows the state and the last 40 runs, and `/setup` lists the feeds that fit and never shows the key. `setup_page` (default on) can turn `/setup` off. The `/config` folder now holds `interests.md` and `policy.md`, made on the first run; they are the household's to edit. A 1.1.0 options file still loads.

## 2.0.0-beta.7

- **Fixed:** the markets strip lives in the before-bed panel beside the evening prep line, sized for it.

## 2.0.0-beta.6

- **Fixed:** the markets strip and the evening panel fit the stage again (verified on the tablet).

## 2.0.0-beta.5

- **New: a markets strip on the evening screen.** Set `market_entities` to the sensors that carry quotes (the defaults are the owner's Yahoo Finance ones: S&P 500, NASDAQ, Dow Inc., Alphabet, Vail Resorts). Each shows the price and the day's change, read from `regularMarketChangePercent`, hidden entirely when the list is empty or every entity is unavailable. Entity list capped at five, chosen in config order. Spanish: `Mercados`.
- **Air quality is always visible, not only when it is bad.** The outdoor AQI now rides on the ambient and evening rails (`AQI 125`) and on the night screen's temperatures line, next to the temperatures. The morning screen keeps its tile.
- **Fixed: long calendar entries no longer run under the right column** (wrap to a second line) on the morning and evening screens.
- **Note:** the evening viewmodel gains `markets` and `marketsLabel` keys only when `market_entities` is set, so parity with 1.x is unaffected for configs without it.

## 2.0.0-beta.4

- **The beta takes over port 8090.** The beta is now the board on the usual port; Sideboard 1.x is stopped and moves aside. In the options only the host port changed.

## 2.0.0-beta.3

- **Fixed:** agenda rows and the ambient next-event line wrap onto a second line instead of running under the right column.

## 2.0.0-beta.2

The Credenza design (see below; version bumped without a changelog entry).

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
- **New options, all optional:** `indoor_humidity_entity`, `outdoor_temp_entity`, `outdoor_humidity_entity`, `outdoor_wind_entity`, `smoke_sensors`, `sensor_places`, `indoor_humidity_high`, `indoor_temp_low`, `sensor_silent_hours` and `ui_scale`. `indoor_temp_low` is compared with the sensor's own reading in Home Assistant's temperature unit and has no app default, so the check is off unless it is set (55 for Fahrenheit, 13 for Celsius). The add-on form starts it at 55, the author's own value, as described below. `indoor_humidity_high` defaults to 60, `sensor_silent_hours` to 6 and `ui_scale` to 1. A blank threshold turns its check off. A 1.1.0 options file still loads.
- **Changed: `day_shows` now accepts `ambient`, and `ambient` is the default for new installs.** An install upgraded from 1.1.0 keeps the `day_shows` value it had saved.
- **New: the add-on package.** The beta installs beside 1.x and does not replace it: slug `sideboard_beta`, name "Sideboard 2 beta", version `2.0.0-beta.1`, and host port 8091 for container port 8090 (1.x keeps 8090). Add the repository with the branch in the address, `https://github.com/drkpxl/sideboard#v2`. `DOCS.md` explains how to install it, copy your 1.x options over, point the tablet at it and go back. The add-on configuration folder is mapped read and write at `/config`, and only the editor writes there. There is no ingress and no Supervisor API access.
- **New: a Dockerfile for the SvelteKit app.** Two stages. The build stage installs with the lockfile (`pnpm install --frozen-lockfile`, no Playwright browsers) and runs the build. The runtime stage is the Home Assistant base image `ghcr.io/home-assistant/base:3.22` with Node 22 and the full ICU data from Alpine, so Spanish dates format correctly. It holds only `build/` and `package.json`, because the app has no runtime dependencies. It sets `HOST=0.0.0.0`, `PORT=8090`, `NODE_ENV=production` and `S6_KEEP_ENV=1`, which keeps `SUPERVISOR_TOKEN` from being scrubbed by the base image's init. The build fails if Node is older than 22.17. `build.yaml` is gone: the base image is named in the `Dockerfile`, as the Home Assistant documentation now asks.
- **New: a build check on GitHub.** `.github/workflows/addon-build.yml` builds the image for amd64 and arm64, starts the amd64 image with a small options file and no Home Assistant, and fails unless `/api/viewmodel` answers with JSON and `/` answers with HTML within 60 seconds. It publishes nothing.
- **Dropped: armv7.** Home Assistant lists only `amd64` and `aarch64` as supported architectures and publishes its base images for those two only, so the add-on no longer lists `armv7`.
- **Changed: the options form is shorter and its defaults are the author's own entities.** Every option now has a name and a help text, in English and Spanish, in `translations/`. The form is in this order: weather and outdoors, indoors, air, energy, calendars, safety sensors and their places, doors, commute, screen times, thresholds, display and language. Seven tuning options are optional and have no default, so they sit behind "Show unused optional configuration options": `gas_therms_per_ft3`, `birdnet_sensor`, `bird_max_age_hours`, `prep_buffer_min`, `max_alerts`, `rain_prob_threshold` and `time_format`. Without a value each one uses the app's own default, which is unchanged. Home Assistant has no entity picker for add-on options, so entities are text fields. Every 1.x option keeps its name and type, and a 1.1.0 options file still validates.
- **Changed: `indoor_temp_low` now has a default, 55.** It is in the sensor's own unit, so it suits a Fahrenheit household: set it to 13 or similar for Celsius, or remove the value to turn the check off. The defaults of the other entity and threshold options are the author's own household too, so replace them with yours.
- **New look: Credenza.** The board is a walnut cabinet: dark panels with brass labels and cream figures in Besley, and a darker night. Act now is a cream card in a brass holder in one fixed place, directly under the top rail on every screen (at the top on night), and the rest of the screen steps down under it instead of being replaced. When the server connection is lost, the same card says so and the screen under it dims. The emergency is a red enamel sign with a cream rim. The bird card is gone from the screens (the data is still in the viewmodel). `ui_scale` now scales the ambient temperature and the Act now lines, and Act now never drops below 64 px type. The stage is 1280 by 800 pixels.
- **Fixed: the Spanish view no longer overflows on the Act now and emergency tiers.** Type scales down before lines are cut.
- **Note:** the first build on a device takes a few minutes; the Supervisor builds the image locally.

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
