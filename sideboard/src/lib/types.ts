/**
 * Shared types for Sideboard 2.
 *
 * Types only: no runtime code and no imports, so server code, Svelte
 * components, `+page.server.ts` files and vitest tests can all import it.
 *
 * The 1.x viewmodel keys are typed from `legacy/server.js` (`buildViewmodel`
 * and its helpers). Where 1.x can produce `null` the type says so.
 */

// ---------------------------------------------------------------------------
// Home Assistant
// ---------------------------------------------------------------------------

/** One entity as returned by `GET /api/states`. */
export interface HaState {
	entity_id: string;
	/** Always a string in HA. Numeric sensors send e.g. "21.5"; may be "unavailable" or "unknown". */
	state: string;
	attributes: Record<string, unknown>;
	/** ISO 8601 timestamps. */
	last_changed: string;
	last_updated: string;
	last_reported?: string;
}

/** Entity id to state. This is the map `computeTiers(states, config, now)` receives. */
export type HaStates = Record<string, HaState>;

// ---------------------------------------------------------------------------
// Config (D3)
// ---------------------------------------------------------------------------

/** Day parts that can be shown. `ambient` is the v2 daytime screen. */
export type Screen = 'morning' | 'evening' | 'night' | 'ambient';

/** `auto` follows the locale; `12` and `24` force the clock style. */
export type TimeFormat = 'auto' | '12' | '24';

/** Day part boundaries, "HH:MM" 24 hour strings in the HA time zone. */
export interface DayPartsConfig {
	/** Default "05:30". */
	morningStart: string;
	/** Default "09:30". */
	morningEnd: string;
	/** Default "16:30". */
	eveningStart: string;
	/** Default "22:30". */
	eveningEnd: string;
	/**
	 * Screen shown between `morningEnd` and `eveningStart`.
	 * 1.x default is `evening`; the v2 default is `ambient`.
	 */
	dayShows: Screen;
}

/** Entity ids, as read from a file. Every key may be missing or null. */
export interface RawEntities {
	weather?: string | null;
	outdoorWeather?: string | null;
	sun?: string | null;
	indoorTemp?: string | null;
	indoorHumidity?: string | null;
	outdoorTemp?: string | null;
	outdoorHumidity?: string | null;
	outdoorWind?: string | null;
	outdoorAqi?: string | null;
	indoorAqi?: string | null;
	energyToday?: string | null;
	waterToday?: string | null;
	gasTotal?: string | null;
	familyCalendar?: string | null;
	binsSource?: string | null;
	nwsAlertEntity?: string | null;
	leakSensors?: (string | null)[] | null;
	coSensors?: (string | null)[] | null;
	smokeSensors?: (string | null)[] | null;
	radonSensor?: string | null;
	doorSensors?: (string | null)[] | null;
	garageDoors?: (string | null)[] | null;
	birdnetSensor?: string | null;
	commuteSensor?: string | null;
	workdaySensor?: string | null;
	commutePresence?: string | null;
	/** New in 2. Market data entities shown on the evening screen (price in the state, day change in `regularMarketChangePercent`). */
	marketEntities?: (string | null)[] | null;
}

/** Entity ids after normalising: lists are arrays, optional entities are `string | null`. */
export interface Entities {
	/** Forecast integration entity (hourly and daily forecasts, modelled "now"). */
	weather: string | null;
	/** Station observation entity, preferred over `weather` for "now". */
	outdoorWeather: string | null;
	/** Usually `sun.sun`. */
	sun: string | null;
	indoorTemp: string | null;
	/** New in 2. Used by `humidity_high`. */
	indoorHumidity: string | null;
	/** New in 2. Ambient source, preferred over the weather entities. */
	outdoorTemp: string | null;
	/** New in 2. */
	outdoorHumidity: string | null;
	/** New in 2. */
	outdoorWind: string | null;
	outdoorAqi: string | null;
	indoorAqi: string | null;
	energyToday: string | null;
	waterToday: string | null;
	gasTotal: string | null;
	/** `calendar.*` entity. */
	familyCalendar: string | null;
	/** `calendar.*` or `todo.*` entity. */
	binsSource: string | null;
	nwsAlertEntity: string | null;
	/** Expected to be `binary_sensor` entities: `on` means leak. */
	leakSensors: string[];
	/** Numeric ppm sensors, or `binary_sensor` entities (`on` means CO detected). */
	coSensors: string[];
	/** New in 2. Expected to be `binary_sensor` entities: `on` means smoke. */
	smokeSensors: string[];
	radonSensor: string | null;
	/** Binary sensors, `on` means open. */
	doorSensors: string[];
	/** Covers, anything but `closed` means open. */
	garageDoors: string[];
	birdnetSensor: string | null;
	commuteSensor: string | null;
	workdaySensor: string | null;
	commutePresence: string | null;
	/** New in 2. See RawEntities.marketEntities. */
	marketEntities: string[];
}

/** One instrument read from Home Assistant for the evening screen. */
export interface MarketQuote {
	/** Short display name, from the entity's friendly_name with a trailing Inc./Corp./Co. removed. */
	name: string;
	/** Price, thousands separators, at most two decimals, in the server locale. */
	value: string;
	/** Day change like "+1.6%" (one decimal, sign included), or null when the entity reports none. */
	change: string | null;
}

/** NWS alert polling options. */
export interface NwsConfig {
	enabled: boolean;
	userAgent: string;
}

/**
 * A config file as read from disk (`local.config.json`, the file named by
 * `SIDEBOARD_CONFIG`) or built from add-on options. Everything is optional:
 * a 1.1.0 config must still boot.
 */
export interface RawConfig {
	port?: number;
	haUrl?: string | null;
	entities?: RawEntities;
	/** New in 2. Entity id to place label, e.g. `{ "binary_sensor.x": "garage" }`. */
	places?: Record<string, string>;
	dayparts?: Partial<DayPartsConfig>;
	prepBufferMin?: number;
	aqiAlertThreshold?: number;
	coAlertPpm?: number;
	radonAlertPciL?: number;
	/** New in 2. Percent. Raise `humidity_high` at or above this. */
	indoorHumidityHigh?: number | null;
	/** New in 2. Indoor temperature in the HA unit. Raise `temp_low` at or below this. */
	indoorTempLow?: number | null;
	/** New in 2. Numeric sensors silent for longer than this many hours raise `sensor_silent`. */
	sensorSilentHours?: number | null;
	maxAlerts?: number;
	birdMaxAgeHours?: number;
	rainProbThreshold?: number;
	gasThermsPerFt3?: number;
	/** New in 2. 0.6 to 1.4. */
	uiScale?: number;
	language?: string | null;
	timeFormat?: string | number | null;
	nws?: Partial<NwsConfig>;
	/** New in 2.x. `false` turns the /setup page off (404). Default true. */
	setupPage?: boolean;
	/** New in 2.x. `off` (default), `shadow` or `live`. See the editor. */
	editorMode?: string | null;
	/** New in 2.x. An Ollama chat endpoint. Blank means Ollama's cloud. */
	editorUrl?: string | null;
	/** New in 2.x. Sent as a bearer token when set. Never logged, never shown. */
	editorApiKey?: string | null;
	/** New in 2.x. One model name. Blank keeps the editor off. */
	editorModel?: string | null;
	/** New in 2.x. Minutes between runs, 5 to 120. Default 15. */
	editorMinutes?: number;
	/** New in 2.x. Entity ids that carry headlines (Home Assistant's feedreader). */
	newsFeeds?: string[];
}

/** The editor's mode: `off` never runs, `shadow` runs and logs, `live` also shows the note. */
export type EditorMode = 'off' | 'shadow' | 'live';

/**
 * The one internal config shape (D3): the 1.x shape plus the new optional
 * keys, normalised. Defaults noted here are the 1.x ones.
 */
export interface Config {
	/** Default 8090. */
	port: number;
	/** HA base URL for dev. Null in the add-on (Supervisor proxy). */
	haUrl: string | null;
	entities: Entities;
	/** Entity id to place label. Empty object when omitted. */
	places: Record<string, string>;
	dayparts: DayPartsConfig;
	/** Minutes before an event to leave. Default 15. */
	prepBufferMin: number;
	/** Default 125. */
	aqiAlertThreshold: number;
	/** Default 9. */
	coAlertPpm: number;
	/** pCi/L. Default 4. */
	radonAlertPciL: number;
	/** Percent. Null means the `humidity_high` check is off. */
	indoorHumidityHigh: number | null;
	/** Null means the `temp_low` check is off. */
	indoorTempLow: number | null;
	/** Hours. Null means the `sensor_silent` check is off. */
	sensorSilentHours: number | null;
	/** Max Act now lines before "+N more". Default 3. */
	maxAlerts: number;
	/** Default 12. */
	birdMaxAgeHours: number;
	/** Percent. Default 40. */
	rainProbThreshold: number;
	/** Default 0.01037. */
	gasThermsPerFt3: number;
	/** 0.6 to 1.4. Default 1. */
	uiScale: number;
	/** Null means follow HA's language. */
	language: string | null;
	/** Default `auto`. */
	timeFormat: TimeFormat;
	nws: NwsConfig;
	/** False answers 404 on /setup. Missing means true. */
	setupPage?: boolean;
	/** The editor settings are always set by `normalizeConfig`. They are optional in the type only so a hand built config (a test fixture) needs none: read them with `editorSettings`. Default `off`. */
	editorMode?: EditorMode;
	/** Default Ollama's cloud chat endpoint. */
	editorUrl?: string;
	/** Empty when unset. A secret: never put it in a viewmodel, a page or a log. */
	editorApiKey?: string;
	/** Empty keeps the editor off. */
	editorModel?: string;
	/** 5 to 120. Default 15. */
	editorMinutes?: number;
	/** Entity ids that carry headlines. Default none. */
	newsFeeds?: string[];
}

/**
 * `/data/options.json` as the add-on writes it: flat snake_case, from
 * `optionsToConfig` in `legacy/server.js`. Every key may be missing.
 */
export interface AddonOptions {
	port?: number;
	weather_entity?: string;
	outdoor_weather_entity?: string;
	indoor_temp_entity?: string;
	outdoor_aqi_entity?: string;
	indoor_aqi_entity?: string;
	energy_today_entity?: string;
	water_today_entity?: string;
	gas_total_entity?: string;
	family_calendar?: string;
	bins_source?: string;
	nws_alert_entity?: string;
	leak_sensors?: string[];
	co_sensors?: string[];
	radon_sensor?: string;
	door_sensors?: string[];
	garage_doors?: string[];
	birdnet_sensor?: string;
	commute_sensor?: string;
	workday_sensor?: string;
	commute_presence?: string;
	morning_start?: string;
	morning_end?: string;
	evening_start?: string;
	evening_end?: string;
	day_shows?: string;
	prep_buffer_min?: number;
	aqi_alert_threshold?: number;
	co_alert_ppm?: number;
	radon_alert_pci_l?: number;
	max_alerts?: number;
	bird_max_age_hours?: number;
	rain_prob_threshold?: number;
	gas_therms_per_ft3?: number;
	language?: string;
	time_format?: string;
	nws_alerts?: boolean;
	nws_user_agent?: string;
	/** New in 2.x. `false` turns the /setup page off. Missing means on. */
	setup_page?: boolean;
	/** New in 2. Indoor humidity sensor entity. */
	indoor_humidity_entity?: string;
	/** New in 2. Outdoor temperature sensor entity, used before the weather entity. */
	outdoor_temp_entity?: string;
	/** New in 2. Outdoor humidity sensor entity, used before the weather entity. */
	outdoor_humidity_entity?: string;
	/** New in 2. Outdoor wind speed sensor entity, used before the weather entity. */
	outdoor_wind_entity?: string;
	/** New in 2. Smoke sensor entities, an emergency when on. */
	smoke_sensors?: string[];
	/** New in 2. Rows of `{ entity, place }`. Later rows win over earlier ones for the same entity. */
	sensor_places?: { entity?: string; place?: string }[];
	/** New in 2. Percent. Blank or missing turns the check off. */
	indoor_humidity_high?: number | null;
	/** New in 2. In Home Assistant's temperature unit. Blank or missing turns the check off. */
	indoor_temp_low?: number | null;
	/** New in 2. Hours. Blank or missing turns the check off. */
	sensor_silent_hours?: number | null;
	/** New in 2. Market data entities shown on the evening screen, in order. Empty hides the strip. */
	market_entities?: string[];
	/** New in 2. 0.6 to 1.4, clamped by `normalizeConfig`. */
	ui_scale?: number;
	/** New in 2.x. `off` (default), `shadow` or `live`. */
	editor_mode?: string;
	/** New in 2.x. An Ollama chat endpoint. Blank means Ollama's cloud. */
	editor_url?: string;
	/** New in 2.x. A secret. Stored by Home Assistant with the add-on options. */
	editor_api_key?: string;
	/** New in 2.x. One model name. Blank keeps the editor off. */
	editor_model?: string;
	/** New in 2.x. 5 to 120, default 15. */
	editor_minutes?: number;
	/** New in 2.x. Entity ids that carry headlines. */
	news_feeds?: string[];
}

// ---------------------------------------------------------------------------
// Tiers (D5)
// ---------------------------------------------------------------------------

export type EmergencyKind = 'leak' | 'co' | 'smoke';

export type ActNowKind =
	| 'sensor_missing'
	| 'sensor_unavailable'
	| 'sensor_silent'
	| 'radon'
	| 'humidity_high'
	| 'temp_low'
	| 'aqi'
	| 'weather_warning'
	| 'door_open'
	/** Home Assistant is not answering (D16). Always first in `actNow`. */
	| 'ha_offline';

export type TierKind = EmergencyKind | ActNowKind;

/** One line on the emergency or Act now screen. */
export interface TierItem<K extends TierKind = TierKind> {
	/** Stable across polls while the condition holds. A new id re-arms the chime or alarm. */
	id: string;
	kind: K;
	/** Ready-to-paint line, localised, e.g. "Leak detected: garage". */
	text: string;
	/** Entity that raised the item, when there is one. */
	entity?: string;
	/** Place label from `config.places`, when one exists. */
	place?: string;
}

export type EmergencyItem = TierItem<EmergencyKind>;
export type ActNowItem = TierItem<ActNowKind>;

export interface Tiers {
	emergency: EmergencyItem[];
	actNow: ActNowItem[];
}

// ---------------------------------------------------------------------------
// Ambient (D6)
// ---------------------------------------------------------------------------

/** The next calendar event as one server-formatted line. */
export interface AmbientNext {
	/** Ready-to-paint line, e.g. a clock time and the event name. */
	text: string;
	/** Event start, ISO 8601. */
	start: string;
	allDay: boolean;
}

/** Numbers are rounded to integers by the server. Null when the source is missing. */
export interface Ambient {
	tempOut: number | null;
	humidity: number | null;
	windSpeed: number | null;
	/** e.g. "mph". */
	windUnit: string;
	/** e.g. "°F". */
	tempUnit: string;
	tempIn: number | null;
	/** Localised condition word, e.g. "Cloudy". Null when unknown. */
	condition: string | null;
	next: AmbientNext | null;
}

// ---------------------------------------------------------------------------
// Layout (D4, D14)
// ---------------------------------------------------------------------------

/** One agenda row, ready to paint. */
export interface PaintRow {
	/** Ready clock ("8:30") or the localised all-day word ("ALL DAY"). Server-computed. */
	time: string;
	name: string;
	/** True for an all-day row, so the client picks the smaller style without comparing strings. */
	allDay: boolean;
}

/**
 * Paint-ready values for the morning screen. The 1.x keys `morning` and `rail`
 * are frozen for the parity test, so everything the 1.x client used to format
 * or derive lives here instead. All server-computed.
 */
export interface MorningPaint {
	/**
	 * Power bar heights, integer percent 6 to 100, one per hour from hour 0 to
	 * the current server hour. The last bar is "now". What 1.x `barsHtml` computed.
	 */
	powerBars: number[];
	/** The number only, the 1.x `fmtTotal` string, e.g. "12.3". The unit is painted beside it. */
	powerTotal: string;
	/** Ready line such as "NOW 1.2 KW" (localised). Null when there is no live reading. */
	powerNow: string | null;
	/** Label under the first bar, the 1.x `fmtHourShort` label for hour 0. */
	axisStart: string;
	/** SVG path data (the `d` attribute) for the commute icon. The server owns the MDI table. Null when no icon. */
	commuteIconPath: string | null;
	/**
	 * True when an Act now item highlights the temperature tile (1.x `alert.tile === 'temperature'`):
	 * a `temp_low` item, or a `weather_warning` whose text matches freeze, frost, cold, winter or heat.
	 */
	tempAlerting: boolean;
	/** True when an Act now item highlights the air quality tile (1.x `alert.tile === 'aqi'`). */
	aqiAlerting: boolean;
	/** Outside temperature with the degree sign, "57°", or "—" when unknown. Server-computed. */
	tempOut: string;
	/** Inside temperature with the degree sign, "68°", or "—" when unknown. Server-computed. */
	tempIn: string;
	/** Outside AQI rounded to an integer, "40", or "—" when unknown. Server-computed. */
	aqiOut: string;
	/** Inside AQI rounded to an integer, "12", or "—" when unknown. Server-computed. */
	aqiIn: string;
	/** Chance of rain with the percent sign, "5%", or "—" when unknown. Server-computed. */
	rainProb: string;
	/** The ready caption under the rain value: the peak line or the chance-of-rain line, localised. Server-computed. */
	rainCaption: string;
	/** Right-hand rail parts after the clock, ready and localised, e.g. ["SUNRISE 6:30", "SUNSET 6:20"]. Server-computed. */
	railParts: string[];
	/** `morning.agenda` ready to paint: the clock or the localised all-day word, and the all-day flag. Server-computed. */
	agenda: PaintRow[];
	/** The take-with-you text for the v2 screen: built from the preferred outside temperature (D17), no em dash (D18). Lines joined by "\n". '' when there is nothing to say. */
	advice: string;
	/** The bins line for the v2 screen, no em dash. Null when there is none. */
	bins: string | null;
}

/** Paint-ready values for the evening screen. Same rules as `MorningPaint`. */
export interface EveningPaint {
	/** Integer percent 6 to 100, one per hour from hour 0 to the current server hour. */
	powerBars: number[];
	/** Same shape as `powerBars`, for water. */
	waterBars: number[];
	/** The 1.x `fmtTotal` string. */
	powerTotal: string;
	/** The 1.x `fmtTotal` string. */
	waterTotal: string;
	/** Formatted gas total. Null when there is no gas reading. */
	gasTotal: string | null;
	/** Label under the first bar (`fmtHourShort`). */
	axisStart: string;
	/** Label under the last bar (`fmtHourShort`, the current server hour). */
	axisEnd: string;
	/** True when the overnight card should show its alert style (storms expected). */
	overnightAlerting: boolean;
	/** Right-hand rail parts after the clock, ready, e.g. ["68° IN", "60° OUT"]. Server-computed. */
	railParts: string[];
	/** Section heading with a middle dot and no dash, e.g. "TOMORROW · THURSDAY". Server-computed. */
	heading: string;
	/** `evening.agenda` ready to paint. Server-computed. */
	agenda: PaintRow[];
	/**
	 * Size class for the overnight headline, chosen by the server from its length:
	 * '' up to 18 characters (one line, 79 px type), 'long' up to 38 (58 px, may wrap to two lines),
	 * 'xlong' beyond (40 px, may wrap, never cut).
	 */
	overnightSize: '' | 'long' | 'xlong';
	/** The before-bed text for the v2 screen, no em dash. Lines joined by "\n". Null when there is none. */
	prep: string | null;
	/** Market quotes for the evening screen, at most 5, in config order. Present only when `market_entities` is set and at least one entity answered, so parity with 1.x holds for configs without it. */
	markets?: MarketQuote[];
	/** The localised label for the markets strip. Present with `markets`. */
	marketsLabel?: string;
}

/** Paint-ready values for the night screen. */
export interface NightPaint {
	/** "68° INSIDE · 60° OUTSIDE" with non-breaking spaces around the dot, or "" when both are unknown. Server-computed. */
	tempsLine: string;
	/** The night condition line for the v2 screen, no em dash. Null when there is none. */
	condition: string | null;
}

/** Paint-ready values for the ambient screen (D6). Every string is localised and server-computed. */
export interface AmbientPaint {
	/** The hero: "57°", or "—" when unknown. */
	temp: string;
	/** '' for a hero of up to 3 characters ("57°", "-5°"), 'wide' for 4 or more ("104°", "-12°"). */
	tempSize: '' | 'wide';
	/** "5 mph", or "—". */
	wind: string;
	/** "WIND". */
	windLabel: string;
	/** "38%", or "—". */
	humidity: string;
	/** "HUMIDITY". */
	humidityLabel: string;
	/** "68° inside", or null when unknown. */
	inside: string | null;
	/** Localised condition word, or null. */
	condition: string | null;
	/** "NEXT". */
	nextLabel: string;
	/** The next calendar event as one line, "3:30 PM · Team practice", or null when there is none. */
	next: string | null;
	/** Right-hand rail parts after the clock, ready, as on the morning screen. */
	railParts: string[];
}

/** Size classes for the emergency layer, chosen by the server from the line count and length. */
export interface TierPaint {
	/**
	 * "rows-N" where N is the number of emergency lines, capped at 8 ("rows-0" when none),
	 * plus " long" when the longest text is over 26 characters or " xlong" when over 40.
	 */
	classes: string;
}

/** The Act now hero, ready to paint. Server-computed. */
export interface ActNowPaint {
	/** The lines to show: the first `maxAlerts` items of `tiers.actNow`. */
	lines: { id: string; text: string }[];
	/** The ready "+2 more" line when items were left out, else null. */
	more: string | null;
	/**
	 * "rows-N" where N is `lines.length` plus one when `more` is set ("rows-0" when none),
	 * plus " long" when the longest shown text is over 30 characters or " xlong" when over 46.
	 */
	classes: string;
	/** The number of painted lines: `lines.length` plus one when `more` is set. The page paints it into `--n`. */
	rows: number;
	/** The character count of the longest text in `lines` (0 when none). The `more` line is not counted. Painted into `--ch`. */
	longest: number;
}

/**
 * Everything the page needs to pick a layout and paint. The client never
 * derives or formats any of it. The only formatting left to the client is the
 * ticking clock and the countdown line, which use `tz`, `locale`, `hour12` and
 * the `inMinTpl` and `inHmTpl` strings from the viewmodel.
 */
export interface Layout {
	/**
	 * The 1.x compact step: the number of Act now rows (including a "+N more"
	 * row) that take height from the body, so the matching `compact-N` class
	 * can shrink the type. In v2 the Act now hero replaces a screen's hero block
	 * and takes no height from the body, so this is normally 0. The step stays
	 * available to the server.
	 */
	compact: number;
	/**
	 * Ready-made class string for the stage. In v2 it is normally "screen";
	 * a nonzero `compact` would give "screen compact compact-2". The client sets it as is.
	 */
	classes: string;
	/** D7 type scale, 0.6 to 1.4, from `config.uiScale`. The client applies it as a CSS variable. */
	uiScale: number;
	/**
	 * What 1.x `fmtDateLine` produced: long weekday, day and long month in the
	 * viewmodel locale and time zone, commas removed, upper-cased. For en-US
	 * that is "SATURDAY NOVEMBER 28".
	 */
	dateLine: string;
	morning: MorningPaint;
	evening: EveningPaint;
	night: NightPaint;
	ambient: AmbientPaint;
	/** Size classes for the emergency layer. */
	emergency: TierPaint;
	/** The Act now hero, ready to paint. */
	actNow: ActNowPaint;
	/** The hero the client paints in place of `actNow` when it has had no frame from the server for 90 seconds (D16). One ready line, localised. Always present. */
	offline: ActNowPaint;
	/**
	 * The editor's one line, or null. Set only in `live` mode, while the editor's last valid pick has
	 * not expired, Home Assistant is answering and no Emergency is showing. Not painted yet.
	 */
	notable: Notable | null;
}

/** One line the editor chose, ready to paint. */
export interface Notable {
	/** Two words, in the board's language: "Worth knowing" or "Para saber". */
	label: string;
	/** The line, at most 60 characters, one line. */
	text: string;
	kind: 'weather' | 'calendar' | 'headline' | 'house';
	/** When the line stops being worth showing, ISO 8601. */
	until: string;
}

/**
 * What the page load returns for ?emergency=demo, ?actnow=demo and ?alert=demo:
 * demo items and their paint, built on the server. The page lays only the
 * non-null parts over the live viewmodel, so a demo URL never hides the other,
 * live tier.
 */
export interface DemoOverlay {
	/** Set only for ?emergency=demo. */
	emergency: { items: EmergencyItem[]; paint: TierPaint } | null;
	/** Set only for ?actnow=demo or ?alert=demo. */
	actNow: { items: ActNowItem[]; paint: ActNowPaint } | null;
}

// ---------------------------------------------------------------------------
// Viewmodel: 1.x keys (D4)
// ---------------------------------------------------------------------------

/** Locale string table sent to the client: the plain-string entries of the language table. */
export type Strings = Record<string, string>;

/** 1.x alert band entry. `tile` names the morning tile the alert highlights. */
export interface Alert {
	text: string;
	tile: 'temperature' | 'aqi' | null;
	id: string;
}

/** The sunrise/sunset/temperature strip. Times are server-formatted clocks. */
export interface Rail {
	sunrise: string | null;
	sunset: string | null;
	tempIn: number | null;
	tempOut: number | null;
}

export interface Countdown {
	/** Localised label, e.g. "NEXT OUT THE DOOR". */
	label: string;
	/** Formatted clock time, or the em dash placeholder "—" when nothing is scheduled. */
	clock: string;
	/** ISO time to leave. Null for "first up tomorrow" and "nothing scheduled". */
	leaveISO: string | null;
	name: string;
}

export interface AgendaItem {
	/** Formatted clock, or the literal string "all day" (not localised in 1.x). */
	time: string;
	name: string;
}

export interface TempPair {
	out: number | null;
	in: number | null;
}

export interface AqiPair {
	out: number | null;
	in: number | null;
}

export interface RainSummary {
	/** Percent, integer. */
	prob: number;
	/** Hour label such as "3pm" or "15:00". Null when no peak worth naming. */
	peak: string | null;
}

/** Hourly values for the day, 24 entries from local midnight. `null` for an hour with no data. */
export type HourlySeries = (number | null)[];

export interface MorningPower {
	total: number | null;
	unit: string;
	/** Live kW from the last ~12 minutes of the day meter. */
	nowKw: number | null;
	hours: HourlySeries;
}

export interface Commute {
	text: string;
	route: string | null;
	/** mdi icon name without the `mdi:` prefix. */
	icon: string | null;
}

export interface Bird {
	name: string;
	/** Scientific name. */
	sci: string | null;
	/** Formatted clock, with " AM" or " PM" in 12 hour mode. */
	when: string;
	source: string | null;
	/** Image URL from the sensor attributes. */
	image: string | null;
	/** Percent, integer. */
	confidence: number | null;
}

export interface MorningVm {
	countdown: Countdown;
	/** At most 4 rows. */
	agenda: AgendaItem[];
	/** One or two lines joined by "\n". Empty string when there is no outdoor temperature. */
	advice: string;
	temperature: TempPair;
	aqi: AqiPair;
	rain: RainSummary;
	power: MorningPower;
	bins: string | null;
	commute: Commute | null;
	bird: Bird | null;
}

export interface OvernightCard {
	main: string;
	sub: string;
	/** True when storms are expected overnight. */
	alert: boolean;
}

export interface TomorrowCard {
	/** e.g. "41° → 63°", or "—" when there is no forecast. */
	main: string;
	sub: string;
}

export interface UsageTile {
	total: number | null;
	unit: string;
	hours: HourlySeries;
}

export interface GasToday {
	value: number;
	/** "therm" when converted from ft³, otherwise the meter's own unit. */
	unit: string;
}

export interface EveningVm {
	/** Upper-case weekday name in the locale. */
	tomorrowName: string;
	/** At most 4 rows. */
	agenda: AgendaItem[];
	/** One or two lines joined by "\n". */
	prep: string | null;
	bird: Bird | null;
	overnight: OvernightCard;
	tomorrow: TomorrowCard;
	power: UsageTile;
	water: UsageTile;
	gas: GasToday | null;
}

export interface Closure {
	text: string;
	open: boolean;
	/** Joined list of open door names. Null when all are closed. */
	names: string | null;
}

export interface NightVm {
	tempIn: number | null;
	tempOut: number | null;
	condition: string | null;
	closure: Closure | null;
	bird: Bird | null;
	/** e.g. "FIRST UP 7:30 · SCHOOL RUN". Null when nothing is scheduled tomorrow. */
	firstUp: string | null;
}

/** The 1.x viewmodel, key for key. The parity test compares these. */
export interface LegacyViewmodel {
	/** ISO 8601. The parity test ignores it. */
	generatedAt: string;
	/** IANA zone from HA config. */
	tz: string;
	/** True once a states poll has succeeded. */
	haOk: boolean;
	/** BCP 47 tag, e.g. "en-US". */
	locale: string;
	hour12: boolean;
	strings: Strings;
	dayparts: DayPartsConfig;
	alerts: Alert[];
	maxAlerts: number;
	rail: Rail;
	morning: MorningVm;
	evening: EveningVm;
	night: NightVm;
}

// ---------------------------------------------------------------------------
// Viewmodel: v2 (D4)
// ---------------------------------------------------------------------------

/** The v2 viewmodel: every 1.x key plus `ambient`, `tiers`, `screen` and `layout`. */
export interface Viewmodel extends LegacyViewmodel {
	ambient: Ambient;
	/** The v2 UI renders `tiers` and ignores `alerts`. */
	tiers: Tiers;
	/** The screen the server says to show now, from the day parts and the server clock. */
	screen: Screen;
	layout: Layout;
}
