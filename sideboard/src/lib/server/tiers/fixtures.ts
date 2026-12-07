/**
 * Test helpers: a config and a baseline states map built from the values in
 * `sideboard/test/fixtures/config.json` and the `baseline` scenario in
 * `scripts/expectations.json`. Copied, not imported, so this directory stays
 * self-contained. All data is synthetic.
 */
import type { Config, HaState, HaStates } from '#lib/types.ts';

export const NOW = new Date('2026-03-11T19:00:00Z');
/** 00:30 local in America/Denver. */
export const NIGHT_NOW = new Date('2026-03-12T06:30:00Z');
export const TZ = 'America/Denver';

export const ID = {
	leakGarage: 'binary_sensor.test_leak_garage',
	leakMeter: 'binary_sensor.test_leak_meter',
	co: 'sensor.test_co_upstairs',
	radon: 'sensor.test_radon',
	temp: 'sensor.test_kitchen_temperature',
	humidity: 'sensor.test_kitchen_humidity',
	aqi: 'sensor.test_outdoor_aqi',
	frontDoor: 'binary_sensor.test_front_door',
	garageDoor: 'cover.test_garage_door'
} as const;

export function testConfig(): Config {
	return {
		port: 8090,
		haUrl: 'http://127.0.0.1:8123',
		entities: {
			weather: 'weather.test_home',
			outdoorWeather: 'weather.test_station',
			sun: 'sun.sun',
			indoorTemp: ID.temp,
			indoorHumidity: ID.humidity,
			outdoorTemp: 'sensor.test_outdoor_temperature',
			outdoorHumidity: 'sensor.test_outdoor_humidity',
			outdoorWind: 'sensor.test_outdoor_wind',
			outdoorAqi: ID.aqi,
			indoorAqi: 'sensor.test_kitchen_aqi',
			energyToday: 'sensor.test_energy_today',
			waterToday: 'sensor.test_water_today',
			gasTotal: 'sensor.test_gas_total',
			familyCalendar: 'calendar.test_family',
			binsSource: 'calendar.test_bins',
			schoolLunchCalendar: null,
			nwsAlertEntity: null,
			leakSensors: [ID.leakGarage, ID.leakMeter],
			coSensors: [ID.co],
			smokeSensors: [],
			radonSensor: ID.radon,
			doorSensors: [ID.frontDoor],
			garageDoors: [ID.garageDoor],
			birdnetSensor: null,
			commuteSensor: null,
			workdaySensor: null,
			commutePresence: null
		},
		places: {
			[ID.leakGarage]: 'garage',
			[ID.leakMeter]: 'water meter',
			[ID.co]: 'upstairs'
		},
		dayparts: {
			morningStart: '05:30',
			morningEnd: '09:30',
			eveningStart: '16:30',
			eveningEnd: '22:30',
			dayShows: 'ambient'
		},
		prepBufferMin: 15,
		aqiAlertThreshold: 125,
		coAlertPpm: 9,
		radonAlertPciL: 4,
		indoorHumidityHigh: 60,
		indoorTempLow: 55,
		sensorSilentHours: 6,
		maxAlerts: 3,
		birdMaxAgeHours: 12,
		rainProbThreshold: 40,
		gasThermsPerFt3: 0.01037,
		uiScale: 1,
		language: 'en',
		timeFormat: '12',
		nws: { enabled: false, userAgent: 'sideboard-test' }
	};
}

/** A 1.1.0-shaped config: none of the keys that are new in 2, no places, no dayShows. */
export function legacyConfig(): Config {
	const c = testConfig() as unknown as Record<string, unknown>;
	const entities = { ...(c.entities as Record<string, unknown>) };
	for (const k of ['indoorHumidity', 'outdoorTemp', 'outdoorHumidity', 'outdoorWind', 'smokeSensors']) {
		delete entities[k];
	}
	delete c.places;
	delete c.indoorHumidityHigh;
	delete c.indoorTempLow;
	delete c.sensorSilentHours;
	delete c.uiScale;
	c.entities = entities;
	const dayparts = { ...(c.dayparts as Record<string, unknown>) };
	delete dayparts.dayShows;
	c.dayparts = dayparts;
	return c as unknown as Config;
}

export const minutes = (n: number) => n * 60_000;
export const hours = (n: number) => n * 3_600_000;

/** Build one state. `ageMs` is how long before `now` it last changed, updated and reported. */
export function mk(
	id: string,
	state: string,
	now: Date,
	attributes: Record<string, unknown> = {},
	ageMs: number = minutes(5)
): HaState {
	const t = new Date(now.getTime() - ageMs).toISOString();
	return { entity_id: id, state, attributes, last_changed: t, last_updated: t, last_reported: t };
}

/** Every entity in the test config at a normal value (the `baseline` scenario). */
export function baselineStates(now: Date): HaStates {
	const list: HaState[] = [
		mk('weather.test_home', 'cloudy', now, { temperature: 57, humidity: 38, wind_speed: 5 }),
		mk('weather.test_station', 'cloudy', now, { temperature: 57, humidity: 38, wind_speed: 5 }),
		mk('sun.sun', 'above_horizon', now),
		mk(ID.temp, '68', now, { unit_of_measurement: '°F', friendly_name: 'Test Kitchen Temperature' }),
		mk(ID.humidity, '35', now, { unit_of_measurement: '%', friendly_name: 'Test Kitchen Humidity' }),
		mk('sensor.test_outdoor_temperature', '57', now, { unit_of_measurement: '°F' }),
		mk('sensor.test_outdoor_humidity', '38', now, { unit_of_measurement: '%' }),
		mk('sensor.test_outdoor_wind', '5', now, { unit_of_measurement: 'mph' }),
		mk(ID.aqi, '40', now, { friendly_name: 'Test Outdoor AQI' }),
		mk('sensor.test_kitchen_aqi', '20', now),
		mk('sensor.test_energy_today', '4.2', now, { unit_of_measurement: 'kWh' }),
		mk('sensor.test_water_today', '60', now, { unit_of_measurement: 'gal' }),
		mk('sensor.test_gas_total', '1200', now, { unit_of_measurement: 'ft³' }),
		mk('calendar.test_family', 'off', now),
		mk('calendar.test_bins', 'off', now),
		mk(ID.leakGarage, 'off', now, { friendly_name: 'Test Leak Garage' }),
		mk(ID.leakMeter, 'off', now, { friendly_name: 'Test Leak Meter' }),
		mk(ID.co, '0', now, { unit_of_measurement: 'ppm', friendly_name: 'Test CO Upstairs' }),
		mk(ID.radon, '1.2', now, { unit_of_measurement: 'pCi/L', friendly_name: 'Test Radon' }),
		mk(ID.frontDoor, 'off', now, { friendly_name: 'Test Front Door Door' }),
		mk(ID.garageDoor, 'closed', now, { friendly_name: 'Test Garage Door' })
	];
	return Object.fromEntries(list.map((s) => [s.entity_id, s]));
}

/** Replace one state in place, keeping its attributes unless new ones are given. */
export function setState(
	states: HaStates,
	id: string,
	state: string,
	now: Date,
	opts: { ageMs?: number; attributes?: Record<string, unknown> } = {}
): void {
	const prev = states[id];
	states[id] = mk(id, state, now, opts.attributes ?? prev?.attributes ?? {}, opts.ageMs ?? minutes(1));
}

export function deepFreeze<T>(o: T): T {
	if (o && typeof o === 'object' && !Object.isFrozen(o)) {
		Object.freeze(o);
		for (const v of Object.values(o as Record<string, unknown>)) deepFreeze(v);
	}
	return o;
}
