import { afterEach, describe, expect, it } from 'vitest';
import { buildAmbient, nextEvent } from '#lib/server/ambient.ts';
import { S } from '#lib/server/state.ts';
import { calEvent, haState, putStates, setup, teardown } from '#lib/server/test-helpers.ts';

afterEach(teardown);

// 2026-03-11T19:00:00Z is 13:00 in Denver (UTC-6, MDT).
const NOW = '2026-03-11T19:00:00Z';

const SENSOR_T = 'sensor.test_outdoor_temperature';
const SENSOR_H = 'sensor.test_outdoor_humidity';
const SENSOR_W = 'sensor.test_outdoor_wind';
const STATION = 'weather.test_station';
const FORECAST = 'weather.test_home';

describe('ambient numbers: each value falls back on its own', () => {
	it('prefers the outdoor sensors, rounded to integers', () => {
		setup({ now: NOW });
		putStates(
			haState(SENSOR_T, '56.6', { unit_of_measurement: '°F' }),
			haState(SENSOR_H, '37.5'),
			haState(SENSOR_W, '4.6', { unit_of_measurement: 'km/h' }),
			haState(STATION, 'cloudy', { temperature: 10, humidity: 10, wind_speed: 10, wind_speed_unit: 'mph' }),
			haState(FORECAST, 'sunny', { temperature: 20, humidity: 20, wind_speed: 20 })
		);
		const a = buildAmbient();
		expect(a.tempOut).toBe(57);
		expect(a.humidity).toBe(38);
		expect(a.windSpeed).toBe(5);
		expect(a.windUnit).toBe('km/h');
	});

	it('goes to the station entity when the sensor is not numeric, per value', () => {
		setup({ now: NOW });
		putStates(
			haState(SENSOR_T, 'unavailable'),
			haState(SENSOR_H, '41'),
			// wind sensor absent altogether
			haState(STATION, 'cloudy', { temperature: 44.4, humidity: 90, wind_speed: 12.4, wind_speed_unit: 'm/s' }),
			haState(FORECAST, 'sunny', { temperature: 20, humidity: 20, wind_speed: 20 })
		);
		const a = buildAmbient();
		expect(a.tempOut).toBe(44); // station
		expect(a.humidity).toBe(41); // sensor still wins here
		expect(a.windSpeed).toBe(12); // station
		expect(a.windUnit).toBe('m/s');
	});

	it('goes to the forecast entity when the station lacks the value', () => {
		setup({ now: NOW });
		putStates(
			haState(STATION, 'cloudy', { temperature: 44 }), // no humidity, no wind
			haState(FORECAST, 'sunny', { temperature: 20, humidity: 33.2, wind_speed: 7.5, wind_speed_unit: 'mph' })
		);
		const a = buildAmbient();
		expect(a.tempOut).toBe(44);
		expect(a.humidity).toBe(33);
		expect(a.windSpeed).toBe(8);
		expect(a.windUnit).toBe('mph');
	});

	it('skips a station that is unavailable', () => {
		setup({ now: NOW });
		putStates(
			haState(STATION, 'unavailable', { temperature: 99 }),
			haState(FORECAST, 'sunny', { temperature: 20 })
		);
		expect(buildAmbient().tempOut).toBe(20);
	});

	it('is null when no source has the value, and the wind unit is the HA unit', () => {
		setup({ now: NOW, windUnit: 'km/h', metric: true });
		const a = buildAmbient();
		expect(a.tempOut).toBeNull();
		expect(a.humidity).toBeNull();
		expect(a.windSpeed).toBeNull();
		expect(a.windUnit).toBe('km/h');
		expect(a.tempUnit).toBe('°C');
		expect(a.tempIn).toBeNull();
		expect(a.condition).toBeNull();
		expect(a.next).toBeNull();
	});

	it('uses the HA wind unit when the source names none', () => {
		setup({ now: NOW, windUnit: 'km/h' });
		putStates(haState(SENSOR_W, '9'));
		const a = buildAmbient();
		expect(a.windSpeed).toBe(9);
		expect(a.windUnit).toBe('km/h');
	});

	it('works with the outdoor sensor entities not configured', () => {
		setup({
			now: NOW,
			config: { entities: { outdoorTemp: null, outdoorHumidity: null, outdoorWind: null } }
		});
		putStates(
			haState(SENSOR_T, '70'),
			haState(STATION, 'cloudy', { temperature: 51, humidity: 60, wind_speed: 3 })
		);
		const a = buildAmbient();
		expect(a.tempOut).toBe(51);
		expect(a.humidity).toBe(60);
		expect(a.windSpeed).toBe(3);
	});

	it('takes the inside temperature from indoorTemp, rounded', () => {
		setup({ now: NOW });
		putStates(haState('sensor.test_kitchen_temperature', '67.5'));
		expect(buildAmbient().tempIn).toBe(68);
	});
});

describe('ambient condition', () => {
	it('is the localised word of the station, then the forecast entity', () => {
		setup({ now: NOW });
		putStates(haState(FORECAST, 'sunny'));
		expect(buildAmbient().condition).toBe('Sunny');
		putStates(haState(STATION, 'partlycloudy'));
		expect(buildAmbient().condition).toBe('Partly cloudy');
	});

	it('is null when the entities are unavailable or unknown', () => {
		setup({ now: NOW });
		putStates(haState(STATION, 'unavailable'), haState(FORECAST, 'unknown'));
		expect(buildAmbient().condition).toBeNull();
	});

	it('is localised', () => {
		setup({ now: NOW, config: { language: 'es' } });
		putStates(haState(STATION, 'cloudy'));
		expect(buildAmbient().condition).toBe('Nublado');
	});
});

describe('ambient next event', () => {
	it('is the first timed event after now from today', () => {
		setup({ now: NOW });
		S.calToday = [
			calEvent('Earlier', '2026-03-11T17:00:00Z'), // 11:00, already started
			calEvent('Test Practice', '2026-03-11T21:30:00Z'), // 15:30
			calEvent('Test Later', '2026-03-11T23:00:00Z')
		];
		expect(nextEvent()).toEqual({
			text: '3:30 PM · Test Practice',
			start: '2026-03-11T21:30:00.000Z',
			allDay: false
		});
	});

	it('skips all-day events', () => {
		setup({ now: NOW });
		S.calToday = [calEvent('Test Holiday', '2026-03-11', true), calEvent('Test Timed', '2026-03-11T20:15:00Z')];
		expect(nextEvent()?.text).toBe('2:15 PM · Test Timed');
		S.calToday = [calEvent('Test Holiday', '2026-03-11', true)];
		expect(nextEvent()).toBeNull();
	});

	it('does not count an event that starts exactly now', () => {
		setup({ now: NOW });
		S.calToday = [calEvent('Test Now', NOW)];
		expect(nextEvent()).toBeNull();
	});

	it('falls to tomorrow with the tomorrow word in front', () => {
		setup({ now: NOW });
		S.calToday = [calEvent('Test Gone', '2026-03-11T14:00:00Z')];
		S.calTomorrow = [calEvent('Test Allday', '2026-03-12', true), calEvent('Test Early', '2026-03-12T14:30:00Z')];
		expect(nextEvent()).toEqual({
			text: 'Tomorrow 8:30 AM · Test Early',
			start: '2026-03-12T14:30:00.000Z',
			allDay: false
		});
	});

	it('says the tomorrow word in Spanish', () => {
		setup({ now: NOW, config: { language: 'es' } });
		S.calTomorrow = [calEvent('Test Early', '2026-03-12T14:30:00Z')];
		expect(nextEvent()?.text).toBe('Mañana 8:30 AM · Test Early');
	});

	it('uses a 24 hour clock with no AM or PM when the config says so', () => {
		setup({ now: NOW, config: { timeFormat: '24' } });
		S.calToday = [calEvent('Test Practice', '2026-03-11T21:30:00Z')];
		expect(nextEvent()?.text).toBe('15:30 · Test Practice');
	});

	it('is null with no events', () => {
		setup({ now: NOW });
		expect(nextEvent()).toBeNull();
	});
});
