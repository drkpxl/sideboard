/**
 * Add-on options mapper. Ported from `optionsToConfig` in `legacy/server.js`:
 * `/data/options.json` is flat snake_case (see `config.yaml`) and is mapped to
 * the nested config shape. R10 extends it with the v2 keys.
 *
 * Nothing here throws on odd input. A value of the wrong type falls back to the
 * default for that key, so a hand-edited options file still boots the board.
 */

import type { AddonOptions, RawConfig, Screen } from '#lib/types.ts';

const SCREENS: readonly string[] = ['morning', 'evening', 'night', 'ambient'];

/** A trimmed non-blank string, else null. */
function s(v: unknown): string | null {
	return typeof v === 'string' && v.trim() !== '' ? v.trim() : null;
}

/** Trimmed non-blank strings from a list. A value that is not a list is an empty list. */
function list(v: unknown): string[] {
	if (!Array.isArray(v)) return [];
	const out: string[] = [];
	for (const item of v) {
		const t = s(item);
		if (t !== null) out.push(t);
	}
	return out;
}

/** A finite number (numeric strings accepted) or null. Blank, null and junk are null. */
function numOrNull(v: unknown): number | null {
	if (typeof v === 'number') return Number.isFinite(v) ? v : null;
	if (typeof v === 'string' && v.trim() !== '') {
		const n = Number(v);
		return Number.isFinite(n) ? n : null;
	}
	return null;
}

function num(v: unknown, fallback: number): number {
	return numOrNull(v) ?? fallback;
}

/**
 * A day part time: a string `H:MM` or `HH:MM` with hour 0 to 23 and minute 0 to 59, or exactly `24:00`
 * (end of the day, valid in 1.x), else `fallback`.
 * A number, a blank string or a time that does not exist (`25:99`) would otherwise break every
 * comparison, so it is the default for that key instead.
 */
export function dayPartTime(v: unknown, fallback: string): string {
	if (typeof v !== 'string') return fallback;
	const m = /^(\d{1,2}):(\d{2})$/.exec(v);
	if (!m) return fallback;
	const h = Number(m[1]);
	const mi = Number(m[2]);
	return (h <= 23 && mi <= 59) || (h === 24 && mi === 0) ? v : fallback;
}

function str(v: unknown, fallback: string): string {
	return typeof v === 'string' ? v : fallback;
}

/** `sensor_places` rows to a record of entity id to label. Later rows win. */
function places(v: unknown): Record<string, string> {
	const map = new Map<string, string>();
	if (Array.isArray(v)) {
		for (const row of v) {
			if (!row || typeof row !== 'object' || Array.isArray(row)) continue;
			const entity = s((row as Record<string, unknown>).entity);
			const place = s((row as Record<string, unknown>).place);
			if (entity !== null && place !== null) map.set(entity, place);
		}
	}
	return Object.fromEntries(map);
}

export function optionsToConfig(o: AddonOptions): RawConfig {
	// A non-object file (null, a list) reads as an empty options file.
	if (!o || typeof o !== 'object') o = {};
	const dayShows = typeof o.day_shows === 'string' ? o.day_shows.trim() : '';
	return {
		port: num(o.port, 8090),
		haUrl: null,
		entities: {
			weather: s(o.weather_entity),
			outdoorWeather: s(o.outdoor_weather_entity),
			sun: 'sun.sun',
			indoorTemp: s(o.indoor_temp_entity),
			indoorHumidity: s(o.indoor_humidity_entity),
			outdoorTemp: s(o.outdoor_temp_entity),
			outdoorHumidity: s(o.outdoor_humidity_entity),
			outdoorWind: s(o.outdoor_wind_entity),
			outdoorAqi: s(o.outdoor_aqi_entity),
			indoorAqi: s(o.indoor_aqi_entity),
			energyToday: s(o.energy_today_entity),
			waterToday: s(o.water_today_entity),
			gasTotal: s(o.gas_total_entity),
			familyCalendar: s(o.family_calendar),
			binsSource: s(o.bins_source),
			nwsAlertEntity: s(o.nws_alert_entity),
			leakSensors: list(o.leak_sensors),
			coSensors: list(o.co_sensors),
			smokeSensors: list(o.smoke_sensors),
			radonSensor: s(o.radon_sensor),
			doorSensors: list(o.door_sensors),
			garageDoors: list(o.garage_doors),
			birdnetSensor: s(o.birdnet_sensor),
			commuteSensor: s(o.commute_sensor),
			workdaySensor: s(o.workday_sensor),
			commutePresence: s(o.commute_presence),
			marketEntities: list(o.market_entities)
		},
		places: places(o.sensor_places),
		dayparts: {
			morningStart: dayPartTime(o.morning_start, '05:30'),
			morningEnd: dayPartTime(o.morning_end, '09:30'),
			eveningStart: dayPartTime(o.evening_start, '16:30'),
			eveningEnd: dayPartTime(o.evening_end, '22:30'),
			// An options file saved by 1.1.0 always carries day_shows, so an upgrade keeps it.
			// Missing or unknown: the v2 default, ambient (D6).
			dayShows: (SCREENS.includes(dayShows) ? dayShows : 'ambient') as Screen
		},
		prepBufferMin: num(o.prep_buffer_min, 15),
		aqiAlertThreshold: num(o.aqi_alert_threshold, 125),
		coAlertPpm: num(o.co_alert_ppm, 9),
		radonAlertPciL: num(o.radon_alert_pci_l, 4),
		// Blank, missing or junk turns the check off.
		indoorHumidityHigh: numOrNull(o.indoor_humidity_high),
		indoorTempLow: numOrNull(o.indoor_temp_low),
		sensorSilentHours: numOrNull(o.sensor_silent_hours),
		maxAlerts: num(o.max_alerts, 3),
		birdMaxAgeHours: num(o.bird_max_age_hours, 12),
		rainProbThreshold: num(o.rain_prob_threshold, 40),
		gasThermsPerFt3: num(o.gas_therms_per_ft3, 0.01037),
		uiScale: num(o.ui_scale, 1),
		language: s(o.language),
		timeFormat: String(o.time_format ?? 'auto'),
		nws: {
			enabled: typeof o.nws_alerts === 'boolean' ? o.nws_alerts : true,
			userAgent: str(o.nws_user_agent, 'day-board-addon')
		},
		// Safe to omit: the /setup page is on unless the key says false.
		setupPage: o.setup_page !== false,
		// The editor is off unless the mode says otherwise. Every key is safe to omit.
		editorMode: s(o.editor_mode),
		editorUrl: s(o.editor_url),
		editorApiKey: s(o.editor_api_key),
		editorModel: s(o.editor_model),
		editorMinutes: numOrNull(o.editor_minutes) ?? undefined,
		newsFeeds: list(o.news_feeds)
	};
}
