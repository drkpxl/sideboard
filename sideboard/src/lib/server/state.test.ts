import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
	S,
	applyHaConfig,
	applyStatesPoll,
	getCalToday,
	getCalTomorrow,
	getDaily,
	getHaMeta,
	getHourly,
	getNwsAlerts,
	getStates,
	getTz,
	trackedIds
} from '#lib/server/state.ts';
import { haState, setup, teardown } from '#lib/server/test-helpers.ts';

afterEach(teardown);

describe('state: tracked entities and getStates', () => {
	beforeEach(() => setup({ now: '2026-03-11T19:00:00Z' }));

	it('tracks every configured entity, the new v2 ones included, once each', () => {
		const ids = trackedIds();
		expect(ids).toContain('sensor.test_kitchen_humidity');
		expect(ids).toContain('sensor.test_outdoor_temperature');
		expect(ids).toContain('sensor.test_outdoor_humidity');
		expect(ids).toContain('sensor.test_outdoor_wind');
		expect(ids).toContain('sensor.test_co_upstairs');
		expect(ids).toContain('cover.test_garage_door');
		expect(ids).not.toContain('calendar.test_family'); // calendars are polled, not state-tracked
		expect(new Set(ids).size).toBe(ids.length);
	});

	it('tracks smoke sensors', () => {
		setup({ config: { entities: { smokeSensors: ['binary_sensor.test_smoke_hall'] } } });
		expect(trackedIds()).toContain('binary_sensor.test_smoke_hall');
	});

	it('keeps the full HaState for tracked entities only', () => {
		applyStatesPoll([
			haState('sensor.test_co_upstairs', '1', {}, { last_updated: '2026-03-11T18:00:00+00:00' }),
			haState('sensor.test_not_tracked', '5')
		]);
		const s = getStates();
		expect(Object.keys(s)).toEqual(['sensor.test_co_upstairs']);
		expect(s['sensor.test_co_upstairs']).toMatchObject({
			entity_id: 'sensor.test_co_upstairs',
			state: '1',
			last_changed: '2026-03-11T12:00:00+00:00',
			last_updated: '2026-03-11T18:00:00+00:00',
			last_reported: '2026-03-11T12:00:00+00:00'
		});
		expect(S.haOk).toBe(true);
	});

	it('an entity that vanished from HA vanishes from the map; one never seen is absent', () => {
		applyStatesPoll([
			haState('sensor.test_co_upstairs', '1'),
			haState('cover.test_garage_door', 'closed')
		]);
		expect(Object.keys(getStates()).sort()).toEqual([
			'cover.test_garage_door',
			'sensor.test_co_upstairs'
		]);
		applyStatesPoll([haState('sensor.test_co_upstairs', '2')]);
		expect(Object.keys(getStates())).toEqual(['sensor.test_co_upstairs']);
		expect(getStates()['cover.test_garage_door']).toBeUndefined();
		expect(getStates()['sensor.test_radon']).toBeUndefined();
	});

	it('exposes the calendar, forecast and NWS accessors', () => {
		expect(getCalToday()).toEqual([]);
		expect(getCalTomorrow()).toEqual([]);
		expect(getDaily()).toEqual([]);
		expect(getHourly()).toEqual([]);
		expect(getNwsAlerts()).toEqual([]);
	});
});

describe('state: HA meta', () => {
	beforeEach(() => setup());

	it('starts on the defaults', () => {
		expect(getTz()).toBe('America/Denver');
		expect(getHaMeta()).toEqual({
			tz: 'America/Denver',
			isMetric: false,
			windUnit: 'mph',
			tempUnit: '°F',
			locale: 'en-US',
			language: null,
			hour12: true,
			nwsPoint: null
		});
	});

	it('applies the HA config: zone, units, language and the NWS point', () => {
		applyHaConfig({
			time_zone: 'Europe/Madrid',
			language: 'es',
			latitude: 40.41678,
			longitude: -3.70379,
			unit_system: { temperature: '°C', wind_speed: 'km/h' }
		});
		// The fixture config pins language to "en", which wins over HA's.
		expect(getHaMeta()).toMatchObject({
			tz: 'Europe/Madrid',
			isMetric: true,
			windUnit: 'km/h',
			tempUnit: '°C',
			language: 'es',
			nwsPoint: '40.4168,-3.7038',
			locale: 'en-US'
		});
	});

	it('follows the HA language when the config does not set one', () => {
		setup({ config: { language: null } });
		applyHaConfig({ language: 'es', unit_system: { temperature: '°F' } });
		expect(getHaMeta().locale).toBe('es-MX');
		expect(getHaMeta().isMetric).toBe(false);
	});
});
