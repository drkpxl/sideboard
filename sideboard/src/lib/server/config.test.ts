import { afterEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadConfigFrom, normalizeConfig } from '#lib/server/config.ts';
import { optionsToConfig } from '#lib/server/options.ts';
import { fixtureConfig } from '#lib/server/test-helpers.ts';
import type { AddonOptions, RawConfig } from '#lib/types.ts';

/** A 1.1.0 config: none of the v2 keys, synthetic ids. */
const CONFIG_110: RawConfig = {
	port: 8090,
	haUrl: 'http://127.0.0.1:8123',
	entities: {
		weather: 'weather.test_home',
		outdoorWeather: 'weather.test_station',
		sun: 'sun.sun',
		indoorTemp: 'sensor.test_kitchen_temperature',
		outdoorAqi: 'sensor.test_outdoor_aqi',
		indoorAqi: 'sensor.test_kitchen_aqi',
		energyToday: 'sensor.test_energy_today',
		waterToday: 'sensor.test_water_today',
		gasTotal: 'sensor.test_gas_total',
		familyCalendar: 'calendar.test_family',
		binsSource: 'calendar.test_bins',
		nwsAlertEntity: null,
		leakSensors: ['binary_sensor.test_leak_garage'],
		coSensors: ['sensor.test_co_upstairs'],
		radonSensor: 'sensor.test_radon',
		doorSensors: ['binary_sensor.test_front_door'],
		garageDoors: ['cover.test_garage_door'],
		birdnetSensor: null,
		commuteSensor: null,
		workdaySensor: null,
		commutePresence: null,
		marketEntities: []
	},
	dayparts: {
		morningStart: '05:30',
		morningEnd: '09:30',
		eveningStart: '16:30',
		eveningEnd: '22:30',
		dayShows: 'evening'
	},
	prepBufferMin: 15,
	aqiAlertThreshold: 125,
	coAlertPpm: 9,
	radonAlertPciL: 4,
	maxAlerts: 3,
	birdMaxAgeHours: 12,
	rainProbThreshold: 40,
	gasThermsPerFt3: 0.01037,
	language: null,
	timeFormat: 'auto',
	nws: { enabled: true, userAgent: 'sideboard-test' }
};

describe('normalizeConfig', () => {
	it('loads a 1.1.0 config and gives every v2 key a safe default', () => {
		const c = normalizeConfig(CONFIG_110);
		expect(c.entities.weather).toBe('weather.test_home');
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
		// A key present in the file is kept, even though the v2 default is 'ambient'.
		expect(c.dayparts.dayShows).toBe('evening');
		expect(c.nws).toEqual({ enabled: true, userAgent: 'sideboard-test' });
	});

	it('defaults dayShows to ambient when a JSON config omits it', () => {
		const raw: RawConfig = { ...CONFIG_110, dayparts: { morningStart: '06:00' } };
		const c = normalizeConfig(raw);
		expect(c.dayparts).toEqual({
			morningStart: '06:00',
			morningEnd: '09:30',
			eveningStart: '16:30',
			eveningEnd: '22:30',
			dayShows: 'ambient'
		});
	});

	it('boots from an empty object with the 1.x defaults', () => {
		const c = normalizeConfig({});
		expect(c.port).toBe(8090);
		expect(c.haUrl).toBeNull();
		expect(c.prepBufferMin).toBe(15);
		expect(c.aqiAlertThreshold).toBe(125);
		expect(c.coAlertPpm).toBe(9);
		expect(c.radonAlertPciL).toBe(4);
		expect(c.maxAlerts).toBe(3);
		expect(c.birdMaxAgeHours).toBe(12);
		expect(c.rainProbThreshold).toBe(40);
		expect(c.gasThermsPerFt3).toBe(0.01037);
		expect(c.timeFormat).toBe('auto');
		expect(c.language).toBeNull();
		expect(c.entities.leakSensors).toEqual([]);
		expect(c.entities.sun).toBeNull();
		// 1.x read a missing `nws` block as disabled.
		expect(c.nws.enabled).toBe(false);
	});

	it('keeps the fixture config values and reads the v2 keys', () => {
		const c = normalizeConfig(fixtureConfig());
		expect(c.entities.indoorHumidity).toBe('sensor.test_kitchen_humidity');
		expect(c.entities.outdoorWind).toBe('sensor.test_outdoor_wind');
		expect(c.places['binary_sensor.test_leak_garage']).toBe('garage');
		expect(c.indoorHumidityHigh).toBe(60);
		expect(c.indoorTempLow).toBe(55);
		expect(c.sensorSilentHours).toBe(6);
		expect(c.dayparts.dayShows).toBe('ambient');
		expect(c.timeFormat).toBe('12');
		expect(c.nws.enabled).toBe(false);
	});

	it('clamps uiScale to 0.6 to 1.4 and falls back to 1 on junk', () => {
		expect(normalizeConfig({ uiScale: 0.1 }).uiScale).toBe(0.6);
		expect(normalizeConfig({ uiScale: 9 }).uiScale).toBe(1.4);
		expect(normalizeConfig({ uiScale: 1.2 }).uiScale).toBe(1.2);
		expect(normalizeConfig({ uiScale: 'abc' as unknown as number }).uiScale).toBe(1);
	});

	it('filters empty entries from entity lists and does not mutate the input', () => {
		const raw: RawConfig = {
			entities: { leakSensors: ['binary_sensor.test_leak_garage', null, ''], coSensors: null }
		};
		const copy = JSON.stringify(raw);
		const c = normalizeConfig(raw);
		expect(c.entities.leakSensors).toEqual(['binary_sensor.test_leak_garage']);
		expect(c.entities.coSensors).toEqual([]);
		expect(JSON.stringify(raw)).toBe(copy);
	});

	it('accepts a numeric timeFormat and rejects an unknown dayShows', () => {
		expect(normalizeConfig({ timeFormat: 24 }).timeFormat).toBe('24');
		expect(normalizeConfig({ timeFormat: 'weird' }).timeFormat).toBe('auto');
		expect(
			normalizeConfig({ dayparts: { dayShows: 'noon' as unknown as 'morning' } }).dayparts.dayShows
		).toBe('ambient');
	});
});

describe('optionsToConfig (add-on options)', () => {
	const options: AddonOptions = {
		port: 8091,
		weather_entity: ' weather.test_home ',
		outdoor_weather_entity: '',
		leak_sensors: ['binary_sensor.test_leak_garage', ''],
		co_sensors: [],
		morning_start: '06:00',
		language: 'es',
		time_format: '24',
		nws_alerts: false
	};

	it('maps flat snake_case to the nested shape with the v2 defaults', () => {
		const raw = optionsToConfig(options);
		expect(raw.entities?.weather).toBe('weather.test_home');
		expect(raw.entities?.outdoorWeather).toBeNull();
		expect(raw.entities?.sun).toBe('sun.sun');
		expect(raw.dayparts?.dayShows).toBe('ambient');
		const c = normalizeConfig(raw);
		expect(c.port).toBe(8091);
		expect(c.dayparts.morningStart).toBe('06:00');
		expect(c.dayparts.dayShows).toBe('ambient');
		expect(c.entities.leakSensors).toEqual(['binary_sensor.test_leak_garage']);
		expect(c.entities.smokeSensors).toEqual([]);
		expect(c.language).toBe('es');
		expect(c.timeFormat).toBe('24');
		expect(c.nws).toEqual({ enabled: false, userAgent: 'day-board-addon' });
		expect(c.uiScale).toBe(1);
		expect(c.places).toEqual({});
		expect(c.indoorHumidityHigh).toBeNull();
	});

	it('boots from an empty options file', () => {
		const c = normalizeConfig(optionsToConfig({}));
		expect(c.port).toBe(8090);
		expect(c.nws.enabled).toBe(true);
		expect(c.dayparts.dayShows).toBe('ambient');
	});
});

describe('loadConfigFrom (source order)', () => {
	const dirs: string[] = [];
	function tmp(): string {
		const d = fs.mkdtempSync(path.join(os.tmpdir(), 'sideboard-config-'));
		dirs.push(d);
		return d;
	}
	afterEach(() => {
		for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
		vi.restoreAllMocks();
	});

	it('prefers the add-on options file over everything else', () => {
		const d = tmp();
		fs.writeFileSync(path.join(d, 'options.json'), JSON.stringify({ port: 8099 }));
		fs.writeFileSync(path.join(d, 'sb.json'), JSON.stringify({ port: 8100 }));
		const c = loadConfigFrom({
			optionsPath: path.join(d, 'options.json'),
			configPath: path.join(d, 'sb.json'),
			searchDirs: [d]
		});
		expect(c.port).toBe(8099);
	});

	it('uses the SIDEBOARD_CONFIG file before local.config.json', () => {
		const d = tmp();
		fs.writeFileSync(path.join(d, 'sb.json'), JSON.stringify({ port: 8100 }));
		fs.writeFileSync(path.join(d, 'local.config.json'), JSON.stringify({ port: 8101 }));
		const c = loadConfigFrom({
			optionsPath: path.join(d, 'missing.json'),
			configPath: path.join(d, 'sb.json'),
			searchDirs: [d]
		});
		expect(c.port).toBe(8100);
	});

	it('finds local.config.json in the second search directory', () => {
		const d = tmp();
		const parent = tmp();
		fs.writeFileSync(path.join(parent, 'local.config.json'), JSON.stringify(CONFIG_110));
		const c = loadConfigFrom({
			optionsPath: path.join(d, 'missing.json'),
			configPath: null,
			searchDirs: [d, parent]
		});
		expect(c.entities.weather).toBe('weather.test_home');
		expect(c.dayparts.dayShows).toBe('evening');
	});

	it('serves defaults, and does not throw, when no source exists or a file is broken', () => {
		const err = vi.spyOn(console, 'error').mockImplementation(() => {});
		const d = tmp();
		fs.writeFileSync(path.join(d, 'broken.json'), '{ not json');
		const c = loadConfigFrom({
			optionsPath: path.join(d, 'missing.json'),
			configPath: path.join(d, 'broken.json'),
			searchDirs: [d]
		});
		expect(c.port).toBe(8090);
		expect(c.entities.leakSensors).toEqual([]);
		expect(err).toHaveBeenCalled();
	});
});
