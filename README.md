# Sideboard

A passive, furniture-grade day dashboard for a wall tablet, built as a Home Assistant add-on. It answers *"what is my day?"*, not "here are forty entity states." Four screens, switched automatically by time of day, designed to be read at a glance from across the kitchen:

- **Morning** — when do I need to leave, what do I wear, what's the rest of today
- **Evening** — what's tomorrow, what happens overnight, what did the house use today
- **Night** — a dimmed clock and nothing else, unless something is happening
- **Ambient**: the daytime screen between morning and evening, with the outside temperature as the hero, wind and humidity, and the next event (version 2)

Any screen can show **Act now** lines (severe-weather warning, poor air quality, a sensor problem) in its main area with a one-time chime for each new item, and an **Emergency** (water leak, carbon monoxide, smoke) that covers the screen in red with a repeating alarm. Nothing on screen is tappable except during an emergency, when a tap silences the alarm.

<img src="photos/sideboard-fire-hd10.jpg" alt="Sideboard running on a Fire HD 10 in a kitchen corner" width="100%">

*Live on a Fire HD 10 in Fully Kiosk Browser.*

### The four screens

The fourth screen is the ambient daytime screen: the outside temperature as large as the screen allows, with wind, humidity and the next calendar event.

<p>
  <img src="photos/screen-morning.png" alt="Morning screen" width="49%">
  <img src="photos/screen-evening.png" alt="Evening screen" width="49%">
</p>
<p>
  <img src="photos/screen-morning-alert.png" alt="Morning screen with air-quality alert band" width="49%">
  <img src="photos/screen-night.png" alt="Night screen" width="49%">
</p>

## Requirements

- Home Assistant OS or Supervised (anything with an add-on store)
- A **weather** integration that supports daily + hourly forecasts (Apple WeatherKit, Met.no, NWS, …)
- A **calendar** integration for your family calendar (CalDAV/iCloud, Google Calendar, Local Calendar)

Everything else is optional and degrades gracefully if absent: indoor temperature and AQI sensors, outdoor AQI (e.g. AirNow), daily energy/water meters, a cumulative gas meter, leak sensors, a bins/waste calendar, and an NWS alerts entity.

## Install

1. In Home Assistant go to **Settings → Add-ons → Add-on Store**.
2. Open the **⋮** menu (top right) → **Repositories**, paste
   `https://github.com/drkpxl/sideboard`
   and click **Add**.
3. Refresh the store page. **Sideboard** appears at the bottom under the new repository.
4. Open it → **Install**. (The image builds locally; give it a minute.)
5. Go to the add-on's **Configuration** tab and point the options at *your* entities — see the reference below. The defaults are one working household's setup and will not match yours.
6. **Start** the add-on, then open `http://<your-ha-host>:8090` in a browser. You should see the current screen with your data.

Authentication is handled through the Supervisor — the add-on never needs a token, and none of your credentials appear in its configuration.

## Install the beta

The beta of Sideboard 2 installs as its own add-on, "Sideboard 2 beta", on port 8090. (Earlier betas used port 8091 so they could coexist with Sideboard 1.x; from 2.0.0-beta.4 the beta is the board on 8090 and 1.x is left stopped.) In Home Assistant open **Settings**, **Apps**, **Install app**, then **Repositories**, and add `https://github.com/drkpxl/sideboard#v2`. The `#v2` is the branch. The first install builds on the device and takes several minutes on a Raspberry Pi. [`sideboard/DOCS.md`](sideboard/DOCS.md) has the steps to install it, copy your 1.x options over and point the tablet at the board.

## Configuration reference

| Option | What it is |
|---|---|
| `weather_entity` | Weather entity used for all forecasts (hourly rain, overnight low, tomorrow) |
| `outdoor_weather_entity` | Optional second weather entity (e.g. an NWS station) preferred for *current* outdoor temp/conditions; falls back to `weather_entity` |
| `indoor_temp_entity` | Indoor temperature sensor (pick one near the tablet) |
| `outdoor_aqi_entity` / `indoor_aqi_entity` | AQI sensors for the air-quality tile |
| `energy_today_entity` | A **daily** energy sensor that resets at midnight (a `utility_meter` helper works perfectly); drives the hourly bars and live kW |
| `water_today_entity` | Same idea for water |
| `gas_total_entity` | A **cumulative** gas meter; the day total is computed as the delta since midnight. ft³ meters are shown in therms, anything else in its own unit |
| `family_calendar` | The calendar for agenda, countdown, and "first up tomorrow" |
| `bins_source` | A `calendar.*` or `todo.*` entity holding waste-collection reminders. Event/item titles are matched for *trash / garbage / recycling / compost* keywords |
| `nws_alert_entity` | Optional sensor from the [NWS Alerts](https://github.com/finity69x2/nws_alerts) HACS integration; if set it becomes the warning source |
| `leak_sensors` | List of `binary_sensor` entities. A leak raises an Emergency. An entity of another kind whose state is not a number is reported as offline |
| `smoke_sensors` | List of smoke alarm entities, expected to be `binary_sensor` entities (an entity of another kind whose state is not a number is reported as offline). A smoke alarm that reports smoke raises an Emergency (version 2) |
| `co_sensors` | List of carbon monoxide sensors: either a numeric ppm sensor or a `binary_sensor` (`on` means carbon monoxide detected). A ppm sensor at or above `co_alert_ppm`, or a binary sensor that is on, raises an Emergency. Any other kind is reported as offline |
| `co_alert_ppm` | Carbon monoxide level in ppm at or above which a numeric CO sensor raises an Emergency. Default 9 |
| `radon_sensor` | Optional radon sensor (Airthings style). Reads pCi/L or Bq/m³ |
| `radon_alert_pci_l` | Radon level in pCi/L at or above which Act now shows a radon line. Default 4 (the EPA action level) |
| `door_sensors` | List of door sensors (`on` means open). Feeds the closed-up check on the night screen and, at night, an Act now line for each open door |
| `garage_doors` | List of garage door entities. Anything not `closed` counts as open, and `unavailable` or `unknown` is ignored |
| `sensor_places` | List of `entity` and `place` pairs, for example the entity `binary_sensor.garage_leak` and the place `garage`. The place label is used in Emergency and Act now lines: "Leak detected: garage". Rows with a blank entity or place are ignored, and a later row wins over an earlier one for the same entity. Leave the list empty to use the cleaned entity name (version 2) |
| `indoor_humidity_entity` | Indoor humidity sensor. Needed for the humidity check; off when blank (version 2) |
| `outdoor_temp_entity` / `outdoor_humidity_entity` / `outdoor_wind_entity` | Optional outdoor sensors for the ambient screen. Each one that is set is preferred over the weather entities' own readings; blank ones fall back to `outdoor_weather_entity`, then `weather_entity` (version 2) |
| `morning_start/end`, `evening_start/end` | Day-part boundaries (HH:MM). Night is everything else; midday shows the screen chosen by `day_shows` |
| `day_shows` | The screen shown between the morning and evening day parts: `morning`, `evening`, `night` or `ambient`. New installs default to `ambient`. An install upgraded from 1.1.0 keeps the value it had saved (version 2) |
| `prep_buffer_min` | Minutes before the next event that the countdown targets ("out the door" time) |
| `aqi_alert_threshold` | Outdoor AQI at or above which Act now shows an air-quality line |
| `indoor_humidity_high` | Indoor humidity (%) at or above which Act now shows "Humidity high". Default 60. Blank turns the check off (version 2) |
| `indoor_temp_low` | Indoor temperature at or below which Act now shows "House is cold". It is compared with the sensor's own reading, in Home Assistant's temperature unit, and it does not convert units for you. It has no default: the check is off until you set it. Use 55 for Fahrenheit or 13 for Celsius (version 2) |
| `sensor_silent_hours` | Hours without a report after which a numeric sensor (a CO ppm sensor, for example) shows as silent in Act now. Range 1 to 720. Default 6. Blank turns the check off. Binary sensors such as leak and smoke alarms are exempt, since a healthy one reports only when something changes. For `leak_sensors`, `smoke_sensors` and `co_sensors`, "offline" means the entity is `unavailable` or `unknown` in Home Assistant, "not found" means the entity id does not exist, and "silent" applies to numeric sensors only (version 2) |
| `max_alerts` | Most Act now lines shown at once, followed by a "+N more" line. Range 1 to 6. Default 3 |
| `rain_prob_threshold` | Precipitation probability (%) that counts as "bring an umbrella" |
| `ui_scale` | Optional. Multiplies the type size on the ambient screen and the Emergency and Act now screens. Range 0.6 to 1.4, default 1. Find the right value on the `/size` page (version 2) |
| `language` | Leave empty to use Home Assistant's language (English and Spanish shipped; contributions welcome) |
| `time_format` | `auto` (from locale), `12`, or `24` |
| `nws_alerts` | Built-in severe-weather polling of api.weather.gov (US only — turn off elsewhere, or set `nws_alert_entity` instead) |
| `nws_user_agent` | Contact string the NWS API asks for; put your email in it |

Units, locale, and timezone come from Home Assistant itself: a metric household in Spanish sees °C, `es` copy, and its own meter units with no extra setup. The one threshold that does not adapt is `indoor_temp_low`, which you set in your sensor's unit.

## What version 2 adds

Version 2.0.0-beta.1 is a beta on the `v2` branch. It is a rewrite as a SvelteKit app with a light client: the server renders every screen and the tablet only paints it. The add-on package is current: it installs as Sideboard 2 beta beside 1.x and builds from the Dockerfile in `sideboard/`, and the Node app described under Local development still runs on its own. Every new option is optional, and a 1.1.0 configuration still loads.

- **Ambient screen.** A daytime screen that shows the outside temperature as large as the screen allows, with wind and humidity beneath it and the next calendar event as one line. `day_shows` chooses which screen the middle of the day shows, and `ambient` is now the default for new installs. Outdoor readings come from `outdoor_temp_entity`, `outdoor_humidity_entity` and `outdoor_wind_entity` when set, and otherwise from the weather entities.
- **Emergency tier.** A water leak (`leak_sensors`), carbon monoxide at or above `co_alert_ppm` (`co_sensors`) or smoke (`smoke_sensors`) takes over every screen with a red background that pulses slowly, one very large line per emergency, and an alarm tone that repeats until the emergency clears. A tap anywhere silences the sound and leaves the red. A new emergency sounds again. This is the only thing on the board that responds to a tap.
- **Act now tier.** Things that need attention but are not an emergency take the main area of whatever screen is showing, up to `max_alerts` lines with a "+N more" line, and chime once per new item: radon at or above `radon_alert_pci_l`, outdoor AQI at or above `aqi_alert_threshold`, a weather warning, indoor humidity at or above `indoor_humidity_high`, indoor temperature at or below `indoor_temp_low`, a door left open at night, and sensor health.
- **Sensor health.** Every sensor in `leak_sensors`, `co_sensors` and `smoke_sensors` is checked. "Not found" means the entity id does not exist, "offline" means the entity is `unavailable` or `unknown` in Home Assistant, and "silent" means a numeric sensor has not reported for `sensor_silent_hours`. A silent leak or smoke sensor is not flagged, because those report only on change. `leak_sensors` and `smoke_sensors` are expected to be `binary_sensor` entities: a `leak_sensors` or `smoke_sensors` entity that is not a `binary_sensor` and whose state is not a number is reported as offline. `co_sensors` takes either a numeric ppm sensor or a `binary_sensor`, and any other kind is reported as offline.
- **Offline state.** The board now says when Home Assistant stops answering: after three failed polls in a row (about a minute), or when no Home Assistant address or token is set, Act now shows "Home Assistant not answering" as its first line, with the time of the last good reading when there was one, and it clears on the next good poll. When the tablet has had no update from the server for 90 seconds, the main area shows "No connection to the Sideboard server" with one chime until updates return, and the page reconnects by itself.
- **Thresholds.** `indoor_humidity_high` is a percentage and has a default of 60. `indoor_temp_low` is in the sensor's own unit and has no default. A blank threshold turns its check off.
- **Place labels.** Use `sensor_places` to say where a sensor is. "Leak detected: garage" reads better across a room than the entity name.
- **`/size`.** Open `http://<host>:8090/size` on the tablet to pick `ui_scale`. It shows the ambient screen full-screen with the current scale in a corner. Tap the right half to step up by 0.1 and the left half to step down. Nothing is saved: read the number off the corner and enter it as `ui_scale`. `/size?scale=0.6` to `/size?scale=1.4` starts at that scale.
- **`/probe`.** Open `http://<host>:8090/probe` to see what the tablet's browser supports: the user agent and WebView version, viewport and pixel ratio, whether the page is a secure context, whether audio started without a tap, whether the Wake Lock API exists, whether storage works, and how long the live connection has stayed open. The alarm needs a kiosk app that allows sound without a tap, and `/probe` tells you whether yours does.
- **Forcing a screen while testing.** Add `?screen=morning`, `?screen=evening`, `?screen=night` or `?screen=ambient` to the address to force that screen. `?emergency=demo` shows a sample emergency with two lines, and `?emergency=demoN` shows N lines, from 1 to 8. `?actnow=demo` shows a sample Act now list with two lines, and `?actnow=demoN` shows N lines, from 1 to 6. `?alert=demo` is the 1.x spelling and shows one Act now line, and `?alert=demoN` shows N lines, from 1 to 6. A demo replaces only the tier it names: the other tier stays live. The emergency demo sounds the alarm.

## The bins calendar

Create a Local Calendar (or a Reminders/CalDAV calendar) in Home Assistant and add recurring events on the nights the bins go out, titled things like `Take out Trash` or `Take out Trash and Recycling`. Point `bins_source` at it. On collection night the morning footer shows *"Bins out tonight — trash & recycling"* and the evening prep block adds *"Bins go out tonight."* No events, no footer.

## Refresh model

The server polls Home Assistant (states every 20 s; calendars and meter history every 5 min; forecasts every 15 min) and pushes a ready-to-render viewmodel to the screen over Server-Sent Events: the tablet never polls. The clock and countdown tick locally every 15 s, day-part switches crossfade, the layout shifts a few pixels each hour against burn-in, and the page reloads itself nightly at 04:10. When the tablet receives no update for 90 seconds, the main area shows "No connection to the Sideboard server" with one chime until updates return, and the page reconnects by itself. When Home Assistant stops answering, the main area says so with the time of the last good reading. Add-on updates arrive through the normal add-on **Update** button when the repository version changes.

## Tablet setup (Fire HD or similar)

Run [Fully Kiosk Browser](https://www.fully-kiosk.com/) pointed at `http://<ha-host>:8090` with:

- **Autoplay audio: on** — required for the alert chime (stock browsers block audio without a touch)
- Keep screen on while plugged in; screensaver off
- Use Fully's scheduled brightness to dim the panel at night — the night screen is dark by design, but the backlight is yours to manage
- Optional: motion-triggered screen wake, remote admin

## Local development

Version 2 is a SvelteKit app in `sideboard/` and needs Node 22.17 or newer and pnpm.

```bash
pnpm -C sideboard install
pnpm -C sideboard build
PORT=8090 HOST=127.0.0.1 HA_URL=http://homeassistant:8123 HA_LL_ACCESS_TOKEN=<token> node sideboard/build/index.js
```

`HA_LL_ACCESS_TOKEN` is a long-lived access token. The app no longer reads a `.env` file: set both variables in the environment of the process. Optional variables:

- `PORT` and `HOST`: where to listen. The default port is 3000, and nothing reads the `port` config key. Set `PORT=8090` to match the add-on.
- `SIDEBOARD_CONFIG`: the path to a config file to use instead of `local.config.json`. If that file cannot be read, the board starts on defaults and does not fall back to `local.config.json`.
- `SIDEBOARD_NOW`: an ISO instant that freezes the server clock. For tests only.

The config is read from, in order, `/data/options.json` (the add-on), the file named by `SIDEBOARD_CONFIG`, then `local.config.json` at the repository root. `local.config.json` uses the nested shape the add-on options map to, and it lists every key, including the version 2 ones. Force screens while testing with `?screen=morning|evening|night|ambient`, `?emergency=demo` and `?emergency=demoN` (N from 1 to 8), `?actnow=demo` and `?actnow=demoN` (N from 1 to 6), and `?alert=demo` and `?alert=demoN` (the 1.x spelling, N from 1 to 6). A demo replaces only the tier it names, and the emergency demo sounds the alarm. With the example command above the tools are at `http://127.0.0.1:8090/size` and `http://127.0.0.1:8090/probe`.

Tests:

```bash
pnpm -C sideboard test          # unit tests
pnpm -C sideboard test:parity   # compares the viewmodel with the 1.x server
pnpm -C sideboard run shots     # screenshots and metrics into notes/shots (needs a build)
scripts/verify.sh               # the full check
```
