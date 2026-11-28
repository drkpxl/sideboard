# Sideboard

A passive, furniture-grade day dashboard for a wall tablet, built as a Home Assistant add-on. It answers *"what is my day?"* — not "here are forty entity states." Three screens, switched automatically by time of day, designed to be read at a glance from across the kitchen:

- **Morning** — when do I need to leave, what do I wear, what's the rest of today
- **Evening** — what's tomorrow, what happens overnight, what did the house use today
- **Night** — a dimmed clock and nothing else, unless something is happening

Any screen can show an **alert band** (severe-weather warning, poor air quality, water leak) with a one-time chime when it appears. Nothing on screen is tappable; there is no interaction at all.

<img src="photos/sideboard-fire-hd10.jpg" alt="Sideboard running on a Fire HD 10 in a kitchen corner" width="100%">

*Live on a Fire HD 10 in Fully Kiosk Browser.*

### The three screens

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
| `leak_sensors` | List of binary sensors that trigger the water-leak alert band |
| `smoke_sensors` | List of smoke alarm entities. A smoke alarm that reports smoke raises an Emergency (version 2) |
| `sensor_places` | List of `entity` and `place` pairs, for example the entity `binary_sensor.garage_leak` and the place `garage`. The place label is used in Emergency and Act now lines: "Leak detected: garage". Rows with a blank entity or place are ignored, and a later row wins over an earlier one for the same entity. Leave the list empty to use the cleaned entity name (version 2) |
| `indoor_humidity_entity` | Indoor humidity sensor. Needed for the humidity check; off when blank (version 2) |
| `outdoor_temp_entity` / `outdoor_humidity_entity` / `outdoor_wind_entity` | Optional outdoor sensors for the ambient screen. Each one that is set is preferred over the weather entities' own readings; blank ones fall back to `outdoor_weather_entity`, then `weather_entity` (version 2) |
| `morning_start/end`, `evening_start/end` | Day-part boundaries (HH:MM). Night is everything else; midday shows the screen chosen by `day_shows` |
| `day_shows` | The screen shown between the morning and evening day parts: `morning`, `evening`, `night` or `ambient`. New installs default to `ambient`. An install upgraded from 1.1.0 keeps the value it had saved (version 2) |
| `prep_buffer_min` | Minutes before the next event that the countdown targets ("out the door" time) |
| `aqi_alert_threshold` | Outdoor AQI at which the alert band fires |
| `indoor_humidity_high` | Indoor humidity (%) at or above which Act now shows "Humidity high". Default 60. Blank turns the check off (version 2) |
| `indoor_temp_low` | Indoor temperature at or below which Act now shows "Temperature low". It is in Home Assistant's temperature unit, so 55 means 55 °F on a Fahrenheit system and 55 °C on a Celsius one; change it to suit. Default 55. Blank turns the check off (version 2) |
| `sensor_silent_hours` | Hours without a report after which a numeric sensor (a CO ppm sensor, for example) shows as silent in Act now. Range 1 to 720. Default 6. Blank turns the check off. Binary sensors such as leak and smoke alarms are exempt, since a healthy one reports only when something changes (version 2) |
| `rain_prob_threshold` | Precipitation probability (%) that counts as "bring an umbrella" |
| `ui_scale` | Multiplies the type size on the ambient and alert screens. Range 0.6 to 1.4, default 1. Find the right value on the `/size` page (version 2) |
| `language` | Leave empty to use Home Assistant's language (English and Spanish shipped; contributions welcome) |
| `time_format` | `auto` (from locale), `12`, or `24` |
| `nws_alerts` | Built-in severe-weather polling of api.weather.gov (US only — turn off elsewhere, or set `nws_alert_entity` instead) |
| `nws_user_agent` | Contact string the NWS API asks for; put your email in it |

Units, locale, and timezone come from Home Assistant itself — a metric household in Spanish sees °C thresholds, `es` copy, and its own meter units with no extra setup.

## What version 2 adds

Version 2.0.0-beta.1 is a beta on the `v2` branch. It is a rewrite as a SvelteKit app with a light client: the server renders every screen and the tablet only paints it. The add-on container packaging is not updated yet, so for now it runs as the Node app described under Local development. Every new option is optional, and a 1.1.0 configuration still loads.

- **Ambient screen.** A daytime screen that shows the outside temperature as large as the screen allows, with wind and humidity beneath it and the next calendar event as one line. `day_shows` chooses which screen the middle of the day shows, and `ambient` is now the default for new installs. Outdoor readings come from `outdoor_temp_entity`, `outdoor_humidity_entity` and `outdoor_wind_entity` when set, and otherwise from the weather entities.
- **Emergency tier.** A water leak (`leak_sensors`), carbon monoxide above `co_alert_ppm` (`co_sensors`) or smoke (`smoke_sensors`) takes over every screen with a red background that pulses slowly, one very large line per emergency, and an alarm tone that repeats until the emergency clears. A tap anywhere silences the sound and leaves the red. A new emergency sounds again. This is the only thing on the board that responds to a tap.
- **Act now tier.** Things that need attention but are not an emergency take the main area of whatever screen is showing, up to `max_alerts` lines with a "+N more" line, and chime once per new item: radon above `radon_alert_pci_l`, outdoor AQI above `aqi_alert_threshold`, a weather warning, indoor humidity at or above `indoor_humidity_high`, indoor temperature at or below `indoor_temp_low`, a door left open at night, and sensor health.
- **Sensor health.** Every sensor in `leak_sensors`, `co_sensors` and `smoke_sensors` is checked. A sensor that does not exist is reported as missing, one that is `unavailable` or `unknown` as offline, and a numeric sensor that has not reported for `sensor_silent_hours` as silent. A silent leak or smoke sensor is not flagged, because those report only on change.
- **Offline state.** The board now says when Home Assistant stops answering: after three failed polls in a row, or when no Home Assistant address or token is set, Act now shows "Home Assistant not answering" as its first line, and it clears on the next good poll. When the tablet itself loses the Sideboard server it shows an offline state until updates return.
- **Thresholds.** `indoor_humidity_high` is a percentage. `indoor_temp_low` is in Home Assistant's temperature unit. A blank threshold turns its check off.
- **Place labels.** Use `sensor_places` to say where a sensor is. "Leak detected: garage" reads better across a room than the entity name.
- **`/size`.** Open `http://<host>:8090/size` on the tablet to pick `ui_scale`. It shows the ambient screen full-screen with the current scale in a corner. Tap the right half to step up by 0.1 and the left half to step down. Nothing is saved: read the number off the corner and enter it as `ui_scale`.
- **`/probe`.** Open `http://<host>:8090/probe` to see what the tablet's browser supports: the user agent and WebView version, viewport and pixel ratio, whether the page is a secure context, whether audio started without a tap, whether the Wake Lock API exists, and how long the live connection has stayed open. The alarm needs a kiosk app that allows sound without a tap, and `/probe` tells you whether yours does.
- **Forcing a screen while testing.** Add `?screen=morning`, `?screen=evening`, `?screen=night` or `?screen=ambient` to the address to force that screen. `?emergency=demo` shows a sample emergency, `?actnow=demo` a sample Act now list and `?alert=demo` a sample alert.

## The bins calendar

Create a Local Calendar (or a Reminders/CalDAV calendar) in Home Assistant and add recurring events on the nights the bins go out, titled things like `Take out Trash` or `Take out Trash and Recycling`. Point `bins_source` at it. On collection night the morning footer shows *"Bins out tonight — trash & recycling"* and the evening prep block adds *"Bins go out tonight."* No events, no footer.

## Refresh model

The server polls Home Assistant (states every 20 s; calendars and meter history every 5 min; forecasts every 15 min) and pushes a ready-to-render viewmodel to the screen over Server-Sent Events — the tablet never polls. The clock and countdown tick locally every 15 s, day-part switches crossfade, the layout shifts a few pixels each hour against burn-in, and the page reloads itself nightly at 04:10. If data stops flowing for 15 minutes a small "data N min old" note appears in the corner. Add-on updates arrive through the normal add-on **Update** button when the repository version changes.

## Tablet setup (Fire HD or similar)

Run [Fully Kiosk Browser](https://www.fully-kiosk.com/) pointed at `http://<ha-host>:8090` with:

- **Autoplay audio: on** — required for the alert chime (stock browsers block audio without a touch)
- Keep screen on while plugged in; screensaver off
- Use Fully's scheduled brightness to dim the panel at night — the night screen is dark by design, but the backlight is yours to manage
- Optional: motion-triggered screen wake, remote admin

## Local development

Version 2 is a SvelteKit app in `sideboard/` and needs Node 22 or newer and pnpm.

```bash
pnpm -C sideboard install
pnpm -C sideboard build
HA_URL=http://homeassistant:8123 HA_LL_ACCESS_TOKEN=<token> node sideboard/build/index.js
```

`HA_LL_ACCESS_TOKEN` is a long-lived access token. The app no longer reads a `.env` file: set both variables in the environment of the process. Optional variables:

- `PORT` and `HOST`: where to listen. The default port is 8090.
- `SIDEBOARD_CONFIG`: the path to a config file to use instead of `local.config.json`.

The config is read from, in order, `/data/options.json` (the add-on), the file named by `SIDEBOARD_CONFIG`, then `local.config.json` at the repository root. `local.config.json` uses the nested shape the add-on options map to, and it lists every key, including the version 2 ones. Force screens while testing with `?screen=morning|evening|night|ambient`, `?emergency=demo`, `?actnow=demo` and `?alert=demo`.

Tests:

```bash
pnpm -C sideboard test          # unit tests
pnpm -C sideboard test:parity   # compares the viewmodel with the 1.x server
scripts/verify.sh               # the full check
```
