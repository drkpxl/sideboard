import { afterEach, describe, expect, it, vi } from 'vitest';
import { S } from '#lib/server/state.ts';
import { computeTiers } from '#lib/server/tiers/index.ts';
import {
	buildLegacy,
	buildViewmodel,
	getViewmodel,
	getViewmodelJson,
	buildTiers,
	isReady,
	refreshViewmodel,
	screen
} from '#lib/server/viewmodel.ts';
import { calEvent, forecast, haState, putStates, setup, teardown } from '#lib/server/test-helpers.ts';

vi.mock('#lib/server/tiers/index.ts', async (importOriginal) => {
	const mod = await importOriginal<typeof import('#lib/server/tiers/index.ts')>();
	return { ...mod, computeTiers: vi.fn(mod.computeTiers) };
});

afterEach(teardown);

const LEGACY_KEYS = [
	'generatedAt',
	'tz',
	'haOk',
	'locale',
	'hour12',
	'strings',
	'dayparts',
	'alerts',
	'maxAlerts',
	'rail',
	'morning',
	'evening',
	'night'
];

describe('screen choice (the 1.x client daypart, on the server)', () => {
	// Denver is UTC-6 on 2026-03-11 (MDT).
	const at = (iso: string, config = {}) => {
		setup({ now: iso, config });
		return screen();
	};

	it('picks the day part from the HA-zone clock at four times', () => {
		expect(at('2026-03-11T12:00:00Z')).toBe('morning'); // 06:00
		expect(at('2026-03-11T19:00:00Z')).toBe('ambient'); // 13:00, dayShows from the fixture
		expect(at('2026-03-12T00:00:00Z')).toBe('evening'); // 18:00
		expect(at('2026-03-12T07:00:00Z')).toBe('night'); // 01:00
	});

	it('uses dayShows for the daytime gap', () => {
		expect(at('2026-03-11T19:00:00Z', { dayparts: { dayShows: 'evening' } })).toBe('evening');
		expect(at('2026-03-11T19:00:00Z', { dayparts: { dayShows: 'morning' } })).toBe('morning');
	});

	it('treats the start as inclusive and the end as exclusive', () => {
		expect(at('2026-03-11T11:29:00Z')).toBe('night'); // 05:29
		expect(at('2026-03-11T11:30:00Z')).toBe('morning'); // 05:30
		expect(at('2026-03-11T15:29:00Z')).toBe('morning'); // 09:29
		expect(at('2026-03-11T15:30:00Z')).toBe('ambient'); // 09:30
		expect(at('2026-03-11T22:29:00Z')).toBe('ambient'); // 16:29
		expect(at('2026-03-11T22:30:00Z')).toBe('evening'); // 16:30
		expect(at('2026-03-12T04:29:00Z')).toBe('evening'); // 22:29
		expect(at('2026-03-12T04:30:00Z')).toBe('night'); // 22:30
	});

	it('follows the time zone, not UTC', () => {
		// 12:00Z is 06:00 in Denver but 14:00 in Berlin.
		setup({ now: '2026-03-11T12:00:00Z', tz: 'Europe/Berlin' });
		expect(screen()).toBe('ambient');
	});
});

describe('buildViewmodel', () => {
	it('has every 1.x key in the 1.x order, then the four v2 keys', () => {
		setup({ now: '2026-03-11T19:00:00Z' });
		const keys = Object.keys(buildViewmodel());
		expect(keys).toEqual([...LEGACY_KEYS, 'ambient', 'tiers', 'screen', 'layout', 'llm']);
	});

	it('is complete before any poll: haOk false, empty but well-formed sections', () => {
		setup({ now: '2026-03-11T19:00:00Z' });
		const vm = getViewmodel();
		expect(vm.haOk).toBe(false);
		expect(vm.tz).toBe('America/Denver');
		expect(vm.locale).toBe('en-US');
		expect(vm.hour12).toBe(true);
		expect(vm.alerts).toEqual([]);
		expect(vm.rail).toEqual({ sunrise: null, sunset: null, tempIn: null, tempOut: null });
		expect(vm.morning.countdown.name).toBe('Nothing scheduled');
		expect(vm.morning.agenda).toEqual([]);
		expect(vm.morning.advice).toBe('');
		expect(vm.morning.power).toEqual({ total: null, unit: 'kWh', nowKw: null, hours: [] });
		expect(vm.evening.tomorrow).toEqual({ main: '—', sub: '' });
		expect(vm.evening.gas).toBeNull();
		expect(vm.night.closure).toBeNull();
		expect(vm.screen).toBe('ambient');
		expect(typeof vm.strings.nextOut).toBe('string');
		expect(isReady()).toBe(false);
	});

	it('is JSON serialisable and getViewmodelJson matches getViewmodel', () => {
		setup({ now: '2026-03-11T19:00:00Z' });
		expect(JSON.parse(getViewmodelJson())).toEqual(JSON.parse(JSON.stringify(getViewmodel())));
	});

	it('derives the 1.x sections from state, with 1.x rounding', () => {
		setup({ now: '2026-03-11T19:00:00Z' });
		putStates(
			haState('weather.test_station', 'cloudy', { temperature: 41.6 }),
			haState('weather.test_home', 'sunny', { temperature: 50 }),
			haState('sensor.test_kitchen_temperature', '68.4'),
			haState('sensor.test_outdoor_aqi', '42'),
			haState('sensor.test_energy_today', '12.3', { unit_of_measurement: 'kWh' }),
			haState('sensor.test_water_today', '40', { unit_of_measurement: 'L' }),
			haState('sun.sun', 'above_horizon', {
				next_rising: '2026-03-12T12:41:00Z',
				next_setting: '2026-03-12T00:20:00Z'
			})
		);
		S.haOk = true;
		S.calToday = [calEvent('Test Dentist', '2026-03-11T21:00:00Z')];
		S.calTomorrow = [calEvent('Test Early', '2026-03-12T14:30:00Z')];
		S.daily = [forecast('2026-03-12T18:00:00Z', { templow: 33, temperature: 58, condition: 'sunny' })];
		const vm = buildViewmodel();
		expect(vm.haOk).toBe(true);
		expect(vm.rail).toEqual({ sunrise: '6:41', sunset: '6:20', tempIn: 68, tempOut: 42 });
		expect(vm.morning.temperature).toEqual({ out: 42, in: 68 });
		expect(vm.morning.aqi).toEqual({ out: 42, in: null });
		expect(vm.morning.countdown.name).toBe('Test Dentist');
		expect(vm.morning.power).toMatchObject({ total: 12.3, unit: 'kWh' });
		expect(vm.evening.water).toMatchObject({ total: 40, unit: 'L' });
		expect(vm.evening.tomorrowName).toBe('THURSDAY');
		expect(vm.evening.tomorrow.main).toBe('33° → 58°');
		expect(vm.night.firstUp).toBe('FIRST UP 8:30 · TEST EARLY');
		expect(vm.night.tempOut).toBe(42);
	});

	it('survives an unparseable sun time', () => {
		setup({ now: '2026-03-11T19:00:00Z' });
		putStates(haState('sun.sun', 'above_horizon', { next_rising: 'soon' }));
		expect(buildViewmodel().rail.sunrise).toBeNull();
	});

	it('speaks Spanish when the config says so', () => {
		setup({ now: '2026-03-11T19:00:00Z', config: { language: 'es' } });
		const vm = buildViewmodel();
		expect(vm.locale).toBe('es-MX');
		expect(vm.morning.countdown.label).toBe('HOY');
		expect(vm.strings.nextOut).toBe('PRÓXIMA SALIDA');
	});

	it('the frozen clock decides generatedAt', () => {
		setup({ now: '2026-03-11T19:00:00Z' });
		expect(buildViewmodel().generatedAt).toBe('2026-03-11T19:00:00.000Z');
	});
});

describe('the four v2 keys', () => {
	it('tiers come from computeTiers with the HA zone, the language and the clock style', () => {
		setup({ now: '2026-03-11T19:00:00Z' });
		S.haOk = true;
		putStates(haState('binary_sensor.test_leak_garage', 'on'));
		const t = buildViewmodel().tiers;
		expect(t.emergency).toHaveLength(1);
		expect(t.emergency[0]).toMatchObject({ kind: 'leak', place: 'garage', text: 'Leak detected: garage' });
		setup({ now: '2026-03-11T19:00:00Z', config: { language: 'es' } });
		S.haOk = true;
		putStates(haState('binary_sensor.test_leak_garage', 'on'));
		expect(buildTiers().emergency[0].text).toBe('Fuga detectada: garage');
	});

	it('passes the direct NWS poll to the tiers', () => {
		setup({ now: '2026-03-11T19:00:00Z' });
		S.haOk = true;
		S.nwsAlerts = [{ event: 'Severe Thunderstorm Warning', ends: '2026-03-12T03:15:00Z' }];
		const [item] = buildTiers().actNow.filter((i) => i.kind === 'weather_warning');
		expect(item.text).toBe('Severe Thunderstorm Warning until 9:15 PM');
	});

	it('tiers are empty before the first states poll', () => {
		setup({ now: '2026-03-11T19:00:00Z' });
		expect(buildTiers()).toEqual({ emergency: [], actNow: [] });
	});

	it('a throw in the tiers gives empty tiers and one log line, never a failed frame', () => {
		setup({ now: '2026-03-11T19:00:00Z' });
		S.haOk = true;
		const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
		vi.mocked(computeTiers).mockImplementationOnce(() => {
			throw new Error('boom');
		});
		try {
			const vm = buildViewmodel();
			expect(vm.tiers).toEqual({ emergency: [], actNow: [] });
			expect(vm.layout.actNow.classes).toBe('rows-0');
			expect(spy).toHaveBeenCalledTimes(1);
		} finally {
			spy.mockRestore();
		}
	});

	it('ambient and layout are real, not placeholders', () => {
		setup({ now: '2026-03-11T19:00:00Z' });
		putStates(haState('sensor.test_outdoor_temperature', '57'));
		const vm = buildViewmodel();
		expect(vm.ambient.tempOut).toBe(57);
		expect(vm.layout.ambient.temp).toBe('57°');
		expect(vm.layout.dateLine).toBe('WEDNESDAY MARCH 11');
	});

	it('the 1.x keys are exactly what the 1.x derivation gives, untouched by the wiring', () => {
		setup({ now: '2026-03-11T19:00:00Z' });
		putStates(
			haState('weather.test_station', 'cloudy', { temperature: 41.6 }),
			haState('sensor.test_kitchen_temperature', '68.4'),
			haState('sensor.test_energy_today', '12.3', { unit_of_measurement: 'kWh' }),
			haState('binary_sensor.test_leak_garage', 'on')
		);
		S.powerHours = [1, 2, null, 4];
		S.calToday = [calEvent('Test Holiday', '2026-03-11', true), calEvent('Test Dentist', '2026-03-11T21:00:00Z')];
		S.calTomorrow = [calEvent('Test Day', '2026-03-12', true)];
		const before = JSON.stringify(buildLegacy());
		const vm = buildViewmodel();
		const legacy = Object.fromEntries(
			Object.entries(vm).filter(([k]) => !['ambient', 'tiers', 'screen', 'layout', 'llm'].includes(k))
		);
		expect(JSON.stringify(legacy)).toBe(before);
		// The agenda still carries the literal 1.x all day string.
		expect(vm.morning.agenda[0]).toEqual({ time: 'all day', name: 'Test Holiday' });
		expect(vm.layout.morning.agenda[0]).toEqual({ time: 'ALL DAY', name: 'Test Holiday', allDay: true });
	});

	it('the fallback viewmodel is complete', () => {
		setup({ now: '2026-03-11T19:00:00Z' });
		expect(Object.keys(getViewmodel().layout)).toEqual(Object.keys(buildViewmodel().layout));
	});
});

describe('the cached viewmodel', () => {
	it('refreshViewmodel stores what getViewmodel returns', () => {
		setup({ now: '2026-03-11T19:00:00Z' });
		const json = refreshViewmodel();
		expect(json).toBe(getViewmodelJson());
		expect(getViewmodel().generatedAt).toBe('2026-03-11T19:00:00.000Z');
		// State changes are not visible until the next refresh: it is the last BUILT viewmodel.
		S.haOk = true;
		expect(getViewmodel().haOk).toBe(false);
		refreshViewmodel();
		expect(getViewmodel().haOk).toBe(true);
	});
});
