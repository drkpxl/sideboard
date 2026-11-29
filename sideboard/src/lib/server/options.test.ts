import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfigFrom, normalizeConfig } from '#lib/server/config.ts';
import { optionsToConfig } from '#lib/server/options.ts';
import type { AddonOptions } from '#lib/types.ts';

/** Every key a 1.1.0 `options.json` carries (as `config.yaml` had it), synthetic ids. */
const OPTIONS_110: AddonOptions = {
	weather_entity: 'weather.test_home',
	outdoor_weather_entity: 'weather.test_station',
	indoor_temp_entity: 'sensor.test_kitchen_temperature',
	outdoor_aqi_entity: 'sensor.test_outdoor_aqi',
	indoor_aqi_entity: 'sensor.test_kitchen_aqi',
	energy_today_entity: 'sensor.test_energy_today',
	water_today_entity: 'sensor.test_water_today',
	gas_total_entity: 'sensor.test_gas_total',
	family_calendar: 'calendar.test_family',
	bins_source: 'calendar.test_bins',
	nws_alert_entity: 'sensor.test_nws_alerts',
	leak_sensors: ['binary_sensor.test_leak_garage', 'binary_sensor.test_leak_meter'],
	co_sensors: ['sensor.test_co_upstairs'],
	radon_sensor: 'sensor.test_radon',
	door_sensors: ['binary_sensor.test_front_door'],
	garage_doors: ['cover.test_garage_door'],
	birdnet_sensor: '',
	commute_sensor: '',
	workday_sensor: '',
	commute_presence: '',
	morning_start: '05:30',
	morning_end: '09:30',
	evening_start: '16:30',
	evening_end: '22:30',
	day_shows: 'evening',
	prep_buffer_min: 15,
	aqi_alert_threshold: 125,
	co_alert_ppm: 9,
	radon_alert_pci_l: 4,
	max_alerts: 3,
	bird_max_age_hours: 12,
	rain_prob_threshold: 40,
	gas_therms_per_ft3: 0.01037,
	language: '',
	time_format: 'auto',
	nws_alerts: true,
	nws_user_agent: 'sideboard-test'
};

/** Every key, old and new, all different from the defaults so a missed key shows. */
const OPTIONS_V2: AddonOptions = {
	port: 8123,
	weather_entity: 'weather.test_home',
	outdoor_weather_entity: 'weather.test_station',
	indoor_temp_entity: 'sensor.test_kitchen_temperature',
	indoor_humidity_entity: 'sensor.test_kitchen_humidity',
	outdoor_temp_entity: 'sensor.test_outdoor_temperature',
	outdoor_humidity_entity: 'sensor.test_outdoor_humidity',
	outdoor_wind_entity: 'sensor.test_outdoor_wind',
	outdoor_aqi_entity: 'sensor.test_outdoor_aqi',
	indoor_aqi_entity: 'sensor.test_kitchen_aqi',
	energy_today_entity: 'sensor.test_energy_today',
	water_today_entity: 'sensor.test_water_today',
	gas_total_entity: 'sensor.test_gas_total',
	family_calendar: 'calendar.test_family',
	bins_source: 'calendar.test_bins',
	nws_alert_entity: 'sensor.test_nws_alerts',
	leak_sensors: ['binary_sensor.test_leak_garage', 'binary_sensor.test_leak_meter'],
	co_sensors: ['sensor.test_co_upstairs'],
	smoke_sensors: ['binary_sensor.test_smoke_hall', 'binary_sensor.test_smoke_bedroom'],
	sensor_places: [
		{ entity: 'binary_sensor.test_leak_garage', place: 'garage' },
		{ entity: 'sensor.test_co_upstairs', place: 'upstairs' }
	],
	radon_sensor: 'sensor.test_radon',
	door_sensors: ['binary_sensor.test_front_door'],
	garage_doors: ['cover.test_garage_door'],
	birdnet_sensor: 'sensor.test_birds',
	commute_sensor: 'sensor.test_commute',
	workday_sensor: 'binary_sensor.test_workday',
	commute_presence: 'person.test_person',
	morning_start: '06:00',
	morning_end: '10:00',
	evening_start: '17:00',
	evening_end: '23:00',
	day_shows: 'ambient',
	prep_buffer_min: 20,
	aqi_alert_threshold: 100,
	co_alert_ppm: 12,
	radon_alert_pci_l: 2.7,
	indoor_humidity_high: 65,
	indoor_temp_low: 50.5,
	sensor_silent_hours: 8,
	max_alerts: 4,
	bird_max_age_hours: 6,
	rain_prob_threshold: 50,
	gas_therms_per_ft3: 0.011,
	ui_scale: 1.2,
	language: 'es',
	time_format: '24',
	nws_alerts: false,
	nws_user_agent: 'sideboard-test-agent'
};

describe('a 1.1.0 options file', () => {
	it('maps and normalises to a complete Config with the v2 keys at their defaults', () => {
		const c = normalizeConfig(optionsToConfig(OPTIONS_110));
		expect(c.entities.indoorHumidity).toBeNull();
		expect(c.entities.outdoorTemp).toBeNull();
		expect(c.entities.outdoorHumidity).toBeNull();
		expect(c.entities.outdoorWind).toBeNull();
		expect(c.entities.smokeSensors).toEqual([]);
		expect(c.places).toEqual({});
		expect(c.indoorHumidityHigh).toBeNull();
		expect(c.indoorTempLow).toBeNull();
		expect(c.sensorSilentHours).toBeNull();
		expect(c.uiScale).toBe(1);
		// 1.1.0 always saved day_shows, so the upgrade keeps it.
		expect(c.dayparts.dayShows).toBe('evening');
		// The 1.x keys still map.
		expect(c.entities.weather).toBe('weather.test_home');
		expect(c.entities.leakSensors).toEqual([
			'binary_sensor.test_leak_garage',
			'binary_sensor.test_leak_meter'
		]);
		expect(c.entities.birdnetSensor).toBeNull();
		expect(c.language).toBeNull();
		expect(c.nws).toEqual({ enabled: true, userAgent: 'sideboard-test' });
	});

	it('boots from an empty or non-object options file', () => {
		for (const bad of [{}, null, [], 'text', 7]) {
			const c = normalizeConfig(optionsToConfig(bad as unknown as AddonOptions));
			expect(c.port).toBe(8090);
			expect(c.dayparts.dayShows).toBe('ambient');
			expect(c.uiScale).toBe(1);
		}
	});
});

describe('a full v2 options file', () => {
	const raw = optionsToConfig(OPTIONS_V2);

	it('maps every old and new key into the raw shape', () => {
		expect(raw.port).toBe(8123);
		const e = raw.entities!;
		expect(e.weather).toBe('weather.test_home');
		expect(e.outdoorWeather).toBe('weather.test_station');
		expect(e.sun).toBe('sun.sun');
		expect(e.indoorTemp).toBe('sensor.test_kitchen_temperature');
		expect(e.indoorHumidity).toBe('sensor.test_kitchen_humidity');
		expect(e.outdoorTemp).toBe('sensor.test_outdoor_temperature');
		expect(e.outdoorHumidity).toBe('sensor.test_outdoor_humidity');
		expect(e.outdoorWind).toBe('sensor.test_outdoor_wind');
		expect(e.outdoorAqi).toBe('sensor.test_outdoor_aqi');
		expect(e.indoorAqi).toBe('sensor.test_kitchen_aqi');
		expect(e.energyToday).toBe('sensor.test_energy_today');
		expect(e.waterToday).toBe('sensor.test_water_today');
		expect(e.gasTotal).toBe('sensor.test_gas_total');
		expect(e.familyCalendar).toBe('calendar.test_family');
		expect(e.binsSource).toBe('calendar.test_bins');
		expect(e.nwsAlertEntity).toBe('sensor.test_nws_alerts');
		expect(e.leakSensors).toEqual([
			'binary_sensor.test_leak_garage',
			'binary_sensor.test_leak_meter'
		]);
		expect(e.coSensors).toEqual(['sensor.test_co_upstairs']);
		expect(e.smokeSensors).toEqual(['binary_sensor.test_smoke_hall', 'binary_sensor.test_smoke_bedroom']);
		expect(e.radonSensor).toBe('sensor.test_radon');
		expect(e.doorSensors).toEqual(['binary_sensor.test_front_door']);
		expect(e.garageDoors).toEqual(['cover.test_garage_door']);
		expect(e.birdnetSensor).toBe('sensor.test_birds');
		expect(e.commuteSensor).toBe('sensor.test_commute');
		expect(e.workdaySensor).toBe('binary_sensor.test_workday');
		expect(e.commutePresence).toBe('person.test_person');
		expect(raw.places).toEqual({
			'binary_sensor.test_leak_garage': 'garage',
			'sensor.test_co_upstairs': 'upstairs'
		});
		expect(raw.dayparts).toEqual({
			morningStart: '06:00',
			morningEnd: '10:00',
			eveningStart: '17:00',
			eveningEnd: '23:00',
			dayShows: 'ambient'
		});
		expect(raw.prepBufferMin).toBe(20);
		expect(raw.aqiAlertThreshold).toBe(100);
		expect(raw.coAlertPpm).toBe(12);
		expect(raw.radonAlertPciL).toBe(2.7);
		expect(raw.indoorHumidityHigh).toBe(65);
		expect(raw.indoorTempLow).toBe(50.5);
		expect(raw.sensorSilentHours).toBe(8);
		expect(raw.maxAlerts).toBe(4);
		expect(raw.birdMaxAgeHours).toBe(6);
		expect(raw.rainProbThreshold).toBe(50);
		expect(raw.gasThermsPerFt3).toBe(0.011);
		expect(raw.uiScale).toBe(1.2);
		expect(raw.language).toBe('es');
		expect(raw.timeFormat).toBe('24');
		expect(raw.nws).toEqual({ enabled: false, userAgent: 'sideboard-test-agent' });
	});

	it('survives normalizeConfig unchanged', () => {
		const c = normalizeConfig(raw);
		expect(c.entities.smokeSensors).toHaveLength(2);
		expect(c.places['sensor.test_co_upstairs']).toBe('upstairs');
		expect(c.indoorTempLow).toBe(50.5);
		expect(c.uiScale).toBe(1.2);
		expect(c.dayparts.dayShows).toBe('ambient');
	});
});

describe('sensor_places', () => {
	const places = (rows: unknown) =>
		optionsToConfig({ sensor_places: rows as AddonOptions['sensor_places'] }).places ?? {};

	it('skips blank rows, trims, and lets later rows win', () => {
		expect(
			places([
				{ entity: ' binary_sensor.test_a ', place: ' garage ' },
				{ entity: '', place: 'nowhere' },
				{ entity: 'binary_sensor.test_b', place: '   ' },
				{ entity: 'binary_sensor.test_c' },
				{ place: 'orphan' },
				{ entity: 'binary_sensor.test_a', place: 'workshop' }
			])
		).toEqual({ 'binary_sensor.test_a': 'workshop' });
	});

	it('ignores rows that are not objects and values that are not lists', () => {
		expect(places([null, 'binary_sensor.test_a', 4, ['x', 'y'], undefined, true])).toEqual({});
		expect(places('binary_sensor.test_a')).toEqual({});
		expect(places({ entity: 'binary_sensor.test_a', place: 'garage' })).toEqual({});
		expect(places(null)).toEqual({});
		expect(places(undefined)).toEqual({});
		expect(places([{ entity: 4, place: 'garage' }, { entity: 'binary_sensor.test_a', place: 4 }])).toEqual({});
	});

	it('keeps a prototype-looking entity id as plain data', () => {
		const p = places([{ entity: '__proto__', place: 'odd' }]);
		expect(Object.keys(p)).toEqual(['__proto__']);
	});
});

describe('thresholds, scale and odd input', () => {
	const norm = (o: Record<string, unknown>) =>
		normalizeConfig(optionsToConfig(o as AddonOptions));

	it('treats a missing, null, blank or junk threshold as off', () => {
		for (const v of [undefined, null, '', '  ', 'high', NaN, {}, []]) {
			const c = norm({ indoor_humidity_high: v, indoor_temp_low: v, sensor_silent_hours: v });
			expect(c.indoorHumidityHigh).toBeNull();
			expect(c.indoorTempLow).toBeNull();
			expect(c.sensorSilentHours).toBeNull();
		}
	});

	it('keeps real thresholds, zero and negatives included, and accepts numeric strings', () => {
		const c = norm({ indoor_humidity_high: 0, indoor_temp_low: -5, sensor_silent_hours: '12' });
		expect(c.indoorHumidityHigh).toBe(0);
		expect(c.indoorTempLow).toBe(-5);
		expect(c.sensorSilentHours).toBe(12);
	});

	it('defaults ui_scale to 1 and clamps it to 0.6 to 1.4', () => {
		expect(norm({}).uiScale).toBe(1);
		expect(norm({ ui_scale: 'big' }).uiScale).toBe(1);
		expect(norm({ ui_scale: 0.1 }).uiScale).toBe(0.6);
		expect(norm({ ui_scale: 9 }).uiScale).toBe(1.4);
		expect(norm({ ui_scale: 1.1 }).uiScale).toBe(1.1);
	});

	it('day_shows: ambient is accepted, missing or unknown is ambient, others are kept', () => {
		expect(norm({ day_shows: 'ambient' }).dayparts.dayShows).toBe('ambient');
		expect(norm({}).dayparts.dayShows).toBe('ambient');
		expect(norm({ day_shows: 'noon' }).dayparts.dayShows).toBe('ambient');
		expect(norm({ day_shows: ['morning'] }).dayparts.dayShows).toBe('ambient');
		expect(norm({ day_shows: 'morning' }).dayparts.dayShows).toBe('morning');
		expect(norm({ day_shows: 'evening' }).dayparts.dayShows).toBe('evening');
		expect(norm({ day_shows: 'night' }).dayparts.dayShows).toBe('night');
	});

	it('blank entity strings are null and non-list sensor lists are empty', () => {
		const c = norm({
			indoor_humidity_entity: '  ',
			outdoor_temp_entity: 4,
			outdoor_humidity_entity: null,
			outdoor_wind_entity: '',
			smoke_sensors: 'binary_sensor.test_smoke',
			leak_sensors: { 0: 'binary_sensor.test_leak' },
			co_sensors: ['sensor.test_co', '', 5, null, ' sensor.test_co2 ']
		});
		expect(c.entities.indoorHumidity).toBeNull();
		expect(c.entities.outdoorTemp).toBeNull();
		expect(c.entities.outdoorHumidity).toBeNull();
		expect(c.entities.outdoorWind).toBeNull();
		expect(c.entities.smokeSensors).toEqual([]);
		expect(c.entities.leakSensors).toEqual([]);
		expect(c.entities.coSensors).toEqual(['sensor.test_co', 'sensor.test_co2']);
	});

	it('falls back to the default for a wrong-typed key and never throws', () => {
		const c = norm({
			port: 'abc',
			prep_buffer_min: 'soon',
			aqi_alert_threshold: {},
			max_alerts: [],
			morning_start: 530,
			nws_alerts: 'yes',
			nws_user_agent: 4,
			time_format: 24
		});
		expect(c.port).toBe(8090);
		expect(c.prepBufferMin).toBe(15);
		expect(c.aqiAlertThreshold).toBe(125);
		expect(c.maxAlerts).toBe(3);
		expect(c.dayparts.morningStart).toBe('05:30');
		expect(c.nws).toEqual({ enabled: true, userAgent: 'day-board-addon' });
		expect(c.timeFormat).toBe('24');
	});
});

describe('through the real loader', () => {
	const dirs: string[] = [];
	afterEach(() => {
		for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
	});

	it('loads a v2 options file with loadConfigFrom', () => {
		const d = fs.mkdtempSync(path.join(os.tmpdir(), 'sideboard-options-'));
		dirs.push(d);
		const file = path.join(d, 'options.json');
		fs.writeFileSync(file, JSON.stringify(OPTIONS_V2));
		const c = loadConfigFrom({ optionsPath: file, configPath: null, searchDirs: [d] });
		expect(c.port).toBe(8123);
		expect(c.entities.indoorHumidity).toBe('sensor.test_kitchen_humidity');
		expect(c.entities.outdoorTemp).toBe('sensor.test_outdoor_temperature');
		expect(c.entities.outdoorHumidity).toBe('sensor.test_outdoor_humidity');
		expect(c.entities.outdoorWind).toBe('sensor.test_outdoor_wind');
		expect(c.entities.smokeSensors).toEqual(OPTIONS_V2.smoke_sensors);
		expect(c.places).toEqual({
			'binary_sensor.test_leak_garage': 'garage',
			'sensor.test_co_upstairs': 'upstairs'
		});
		expect(c.indoorHumidityHigh).toBe(65);
		expect(c.indoorTempLow).toBe(50.5);
		expect(c.sensorSilentHours).toBe(8);
		expect(c.uiScale).toBe(1.2);
		expect(c.dayparts.dayShows).toBe('ambient');
		expect(c.language).toBe('es');
		expect(c.timeFormat).toBe('24');
	});

	it('loads a 1.1.0 options file with loadConfigFrom', () => {
		const d = fs.mkdtempSync(path.join(os.tmpdir(), 'sideboard-options-'));
		dirs.push(d);
		const file = path.join(d, 'options.json');
		fs.writeFileSync(file, JSON.stringify(OPTIONS_110));
		const c = loadConfigFrom({ optionsPath: file, configPath: null, searchDirs: [d] });
		expect(c.entities.weather).toBe('weather.test_home');
		expect(c.entities.smokeSensors).toEqual([]);
		expect(c.places).toEqual({});
		expect(c.indoorTempLow).toBeNull();
		expect(c.uiScale).toBe(1);
		expect(c.dayparts.dayShows).toBe('evening');
	});
});

describe('config.yaml', () => {
	const yaml = fs.readFileSync(fileURLToPath(new URL('../../../config.yaml', import.meta.url)), 'utf8');

	/** Top-level keys (two-space indent) of one top-level block, no YAML dependency. */
	function keysOf(block: string): string[] {
		const lines = yaml.split('\n');
		const start = lines.findIndex((l) => l === `${block}:`);
		expect(start).toBeGreaterThanOrEqual(0);
		const keys: string[] = [];
		for (let i = start + 1; i < lines.length; i++) {
			const l = lines[i];
			if (/^\S/.test(l)) break;
			const m = /^ {2}([a-z0-9_]+):/.exec(l);
			if (m) keys.push(m[1]);
		}
		return keys;
	}

	/** The option keys the mapper reads, recorded by a Proxy. */
	function keysRead(): Set<string> {
		const seen = new Set<string>();
		const probe = new Proxy({}, {
			get: (_t, key) => {
				if (typeof key === 'string') seen.add(key);
				return undefined;
			}
		});
		optionsToConfig(probe as AddonOptions);
		return seen;
	}

	/** The schema type of a key (the text after `key:` on its line), or null when it is a block. */
	function schemaType(key: string): string | null {
		const m = new RegExp(`^ {2}${key}:[ ]*(\\S.*)$`, 'm').exec(yaml.slice(yaml.indexOf('\nschema:')));
		return m ? m[1].trim() : null;
	}

	it('has every option in the schema, and a schema key without a default only when it is optional', () => {
		const options = keysOf('options');
		const schema = keysOf('schema');
		// Sanity floor: the form shows 40 defaults and hides 7 tuning options (addon-defaults.test.ts).
		expect(options.length).toBeGreaterThan(30);
		// Every default has a schema entry.
		expect(options.filter((k) => !schema.includes(k))).toEqual([]);
		// A key may be schema-only when its schema type ends in `?`.
		const schemaOnly = schema.filter((k) => !options.includes(k));
		// The tuning options whose app default is the owner's value are hidden (see addon-defaults.test.ts).
		expect(schemaOnly).toContain('birdnet_sensor');
		for (const k of schemaOnly) expect(schemaType(k)?.endsWith('?')).toBe(true);
	});

	it('R11 S15: indoor_temp_low is optional in the schema, and the mapper keeps it off when it is missing', () => {
		// Phase 3: config.yaml carries the owner's own 55 as the default (the add-on defaults are his
		// config, proved equal in addon-defaults.test.ts), so the default is no longer absent.
		expect(keysOf('schema')).toContain('indoor_temp_low');
		expect(schemaType('indoor_temp_low')).toBe('float?');
		expect(optionsToConfig({} as AddonOptions).indoorTempLow).toBeNull();
	});

	it('R11 S15: ui_scale is optional in the schema', () => {
		expect(schemaType('ui_scale')).toBe('float(0.6,1.4)?');
	});

	it('has no duplicate keys', () => {
		for (const block of ['options', 'schema']) {
			const keys = keysOf(block);
			expect(new Set(keys).size).toBe(keys.length);
		}
	});

	it('only offers options the mapper reads', () => {
		const read = keysRead();
		const missed = keysOf('options').filter((k) => !read.has(k));
		expect(missed).toEqual([]);
	});

	it('carries the v2 options with their defaults and schema', () => {
		const line = (re: string) => expect(yaml).toMatch(new RegExp(`^${re}$`, 'm'));
		line('  day_shows: ambient');
		line('  indoor_humidity_high: 60');
		line('  sensor_silent_hours: 6');
		line('  ui_scale: 1');
		line('  smoke_sensors: \\[\\]');
		line('  indoor_humidity_high: int\\(0,100\\)\\?');
		line('  indoor_temp_low: float\\?');
		line('  sensor_silent_hours: int\\(1,720\\)\\?');
		line('  ui_scale: float\\(0\\.6,1\\.4\\)\\?');
		line('  day_shows: list\\(morning\\|evening\\|night\\|ambient\\)');
		expect(yaml).toMatch(/^ {2}sensor_places:\n {4}- entity: str\n {6}place: str$/m);
		expect(yaml).toMatch(/^ {2}smoke_sensors:\n {4}- str$/m);
		for (const k of [
			'indoor_humidity_entity',
			'outdoor_temp_entity',
			'outdoor_humidity_entity',
			'outdoor_wind_entity'
		]) {
			// The defaults are the owner's sensors now (addon-defaults.test.ts), so only the type is fixed here.
			line(`  ${k}: str\\?`);
		}
	});
});

describe('the editor options', () => {
	const cfg = (o: Record<string, unknown>) => normalizeConfig(optionsToConfig(o as AddonOptions));

	it('are off, empty and at their defaults for a 1.1.0 options file', () => {
		const c = normalizeConfig(optionsToConfig(OPTIONS_110));
		expect(c.editorMode).toBe('off');
		expect(c.editorUrl).toBe('https://ollama.com/api/chat');
		expect(c.editorApiKey).toBe('');
		expect(c.editorModel).toBe('');
		expect(c.editorMinutes).toBe(15);
		expect(c.newsFeeds).toEqual([]);
		for (const bad of [{}, null, [], 'text', 7]) expect(cfg(bad as never).editorMode).toBe('off');
	});

	it('are read from the flat snake_case keys', () => {
		const c = cfg({
			editor_mode: 'live',
			editor_url: ' http://127.0.0.1:11434/api/chat ',
			editor_api_key: ' key-value ',
			editor_model: ' test-model:1b ',
			editor_minutes: 30,
			news_feeds: ['event.test_feed', ' sensor.test_titles ', '', 4, 'event.test_feed']
		});
		expect(c).toMatchObject({
			editorMode: 'live',
			editorUrl: 'http://127.0.0.1:11434/api/chat',
			editorApiKey: 'key-value',
			editorModel: 'test-model:1b',
			editorMinutes: 30,
			newsFeeds: ['event.test_feed', 'sensor.test_titles']
		});
		expect(cfg({ editor_mode: 'shadow' }).editorMode).toBe('shadow');
	});

	it('read a mode that is not one of the three as off, and are case blind', () => {
		for (const m of ['', 'on', 'yes', 'LIVE?', 7, null, true]) expect(cfg({ editor_mode: m }).editorMode, String(m)).toBe('off');
		expect(cfg({ editor_mode: 'LIVE' }).editorMode).toBe('live');
		expect(cfg({ editor_mode: ' Shadow ' }).editorMode).toBe('shadow');
	});

	it('clamp the minutes to 5 to 120 and fall back to 15', () => {
		expect(cfg({ editor_minutes: 1 }).editorMinutes).toBe(5);
		expect(cfg({ editor_minutes: 500 }).editorMinutes).toBe(120);
		expect(cfg({ editor_minutes: 12.4 }).editorMinutes).toBe(12);
		expect(cfg({ editor_minutes: '20' }).editorMinutes).toBe(20);
		for (const m of [null, '', 'soon', NaN, {}, []]) expect(cfg({ editor_minutes: m }).editorMinutes, String(m)).toBe(15);
	});

	it('use Ollama\u2019s cloud for a blank or missing address, and a list that is not a list is empty', () => {
		for (const u of [undefined, null, '', '   ', 7]) expect(cfg({ editor_url: u }).editorUrl).toBe('https://ollama.com/api/chat');
		expect(cfg({ news_feeds: 'event.test_feed' }).newsFeeds).toEqual([]);
		expect(cfg({ news_feeds: null }).newsFeeds).toEqual([]);
	});

	it('survive normalizeConfig when given as the raw shape, a hand written config', () => {
		const c = normalizeConfig({ editorMode: 'shadow', editorModel: 'm', editorMinutes: 7, newsFeeds: ['event.a_b'] });
		expect(c).toMatchObject({ editorMode: 'shadow', editorModel: 'm', editorMinutes: 7, newsFeeds: ['event.a_b'] });
	});

	it('load from a 1.1.0 options file through the real loader, and stay off', () => {
		const d = fs.mkdtempSync(path.join(os.tmpdir(), 'sideboard-options-'));
		try {
			const file = path.join(d, 'options.json');
			fs.writeFileSync(file, JSON.stringify(OPTIONS_110));
			const c = loadConfigFrom({ optionsPath: file, configPath: null, searchDirs: [d] });
			expect(c.editorMode).toBe('off');
			expect(c.newsFeeds).toEqual([]);
		} finally {
			fs.rmSync(d, { recursive: true, force: true });
		}
	});
});
