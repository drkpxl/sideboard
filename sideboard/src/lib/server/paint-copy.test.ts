import { afterEach, describe, expect, it } from 'vitest';
import {
	adviceSentence,
	binsLine,
	eveningPrep,
	nightCondition,
	outsideTemp
} from '#lib/server/derive.ts';
import { getLang } from '#lib/server/i18n.ts';
import { buildLayout, emptyLayout, offlinePaint } from '#lib/server/layout.ts';
import { PAINT_SENTENCES, paintSentences } from '#lib/server/paint-strings.ts';
import { S } from '#lib/server/state.ts';
import { calEvent, forecast, haState, putStates, setup, teardown } from '#lib/server/test-helpers.ts';
import { buildViewmodel } from '#lib/server/viewmodel.ts';
import type { Viewmodel } from '#lib/types.ts';

afterEach(teardown);

// Wednesday 2026-03-11, 13:00 in Denver (MDT, UTC-6).
const NOW = '2026-03-11T19:00:00Z';
const SENSOR = 'sensor.test_outdoor_temperature';
const STATION = 'weather.test_station';
const HOME = 'weather.test_home';
const DASHES = /[\u2014\u2013]/;

describe('own sensors first (D17)', () => {
	function states(sensor: string, station: string, home: string) {
		putStates(
			haState(SENSOR, sensor),
			haState(STATION, station === 'unavailable' ? 'unavailable' : 'cloudy', { temperature: 60 }),
			haState(HOME, home === 'unavailable' ? 'unavailable' : 'sunny', { temperature: 62 })
		);
	}

	it('paints the sensor while the 1.x keys keep the station: 57 against 60', () => {
		setup({ now: NOW });
		states('57', 'live', 'live');
		S.haOk = true;
		const vm = buildViewmodel();
		expect(vm.layout.morning.tempOut).toBe('57°');
		expect(vm.morning.temperature.out).toBe(60);
		expect(vm.rail.tempOut).toBe(60);
		expect(vm.night.tempOut).toBe(60);
		expect(vm.layout.evening.railParts).toContain('57° OUT');
		expect(vm.layout.night.tempsLine).toContain('57° OUTSIDE');
		expect(vm.layout.ambient.temp).toBe('57°');
		// The 1.x advice sentence is built from 60, the v2 one from 57.
		expect(vm.morning.advice).toBe('Light layer — 60° out.');
		expect(vm.layout.morning.advice).toBe("Jacket: it's 57° out.");
	});

	it('falls back to the station, then the forecast entity, in that order', () => {
		setup({ now: NOW });
		states('unavailable', 'live', 'live');
		expect(outsideTemp()).toBe(60);
		expect(buildViewmodel().layout.morning.tempOut).toBe('60°');
		states('not a number', 'unavailable', 'live');
		expect(outsideTemp()).toBe(62);
		expect(buildViewmodel().layout.morning.tempOut).toBe('62°');
		states('unknown', 'unavailable', 'unavailable');
		expect(outsideTemp()).toBeNull();
		expect(buildViewmodel().layout.morning.tempOut).toBe('—');
	});

	it('paints exactly the 1.x temperature when no outdoorTemp sensor is configured', () => {
		setup({ now: NOW, config: { entities: { outdoorTemp: null } } });
		states('57', 'live', 'live');
		const vm = buildViewmodel();
		expect(vm.layout.morning.tempOut).toBe('60°');
		expect(vm.morning.temperature.out).toBe(60);
		expect(vm.layout.evening.railParts).toContain('60° OUT');
		expect(vm.layout.night.tempsLine).toContain('60° OUTSIDE');
		expect(vm.layout.morning.advice).toBe('Light layer: 60° out.');
	});
});

describe('the 1.x helpers keep their behaviour by default', () => {
	it('gives the same text with no argument as with the 1.x table and its own temperature', () => {
		setup({ now: NOW });
		putStates(haState(STATION, 'rainy', { temperature: 40 }));
		S.binsEvents = [{ when: '2026-03-12T06:00:00.000Z', kind: 'trash & recycling' }];
		expect(adviceSentence()).toBe('Warm coat — it\'s 40° out.\nUmbrella — raining now.');
		expect(adviceSentence(getLang())).toBe(adviceSentence());
		expect(adviceSentence(getLang(), undefined)).toBe(adviceSentence());
		expect(binsLine()).toBe('Bins out tonight — trash & recycling');
		expect(binsLine(getLang())).toBe(binsLine());
		expect(eveningPrep(getLang())).toBe(eveningPrep());
		expect(nightCondition(getLang())).toBe(nightCondition());
	});

	it('takes the temperature argument over the station, and null means none', () => {
		setup({ now: NOW });
		putStates(haState(STATION, 'cloudy', { temperature: 40 }));
		expect(adviceSentence(getLang(), 75)).toBe('No jacket needed — 75° out.');
		expect(adviceSentence(getLang(), null)).toBe('');
	});
});

describe('v2 sentences carry no em dash or en dash (D18)', () => {
	const LANGS = ['en', 'es'] as const;

	function adviceCases(): { temp: number; condition?: string; hi?: number; rainLater?: 'from' | 'likely' }[] {
		return [
			{ temp: 30 },
			{ temp: 40 },
			{ temp: 55 },
			{ temp: 65 },
			{ temp: 65, hi: 72 },
			{ temp: 75 },
			{ temp: 75, hi: 95 },
			{ temp: 75, condition: 'rainy' },
			{ temp: 75, rainLater: 'from' },
			{ temp: 75, rainLater: 'likely' }
		];
	}

	for (const language of LANGS) {
		describe(language, () => {
			const fresh = () => setup({ now: NOW, config: { language } });

			it('advice: every band, umbrella now and later', () => {
				for (const c of adviceCases()) {
					fresh();
					putStates(haState(STATION, c.condition ?? 'sunny', { temperature: c.temp }));
					S.daily = c.hi === undefined ? [] : [forecast('2026-03-11T18:00:00Z', { temperature: c.hi, templow: 30 })];
					if (c.rainLater === 'from') S.hourly = [forecast('2026-03-11T21:00:00Z', { precipitation_probability: 60 })];
					if (c.rainLater === 'likely') S.hourly = [forecast('2026-03-11T18:30:00Z', { precipitation_probability: 60 })];
					const text = adviceSentence(paintSentences(), c.temp);
					expect(text, JSON.stringify(c)).not.toBe('');
					expect(text, JSON.stringify(c)).not.toMatch(DASHES);
					// Same decisions as the 1.x text: the same number of lines.
					expect(text.split('\n').length).toBe(adviceSentence(undefined, c.temp).split('\n').length);
				}
			});

			it('bins with one and two kinds', () => {
				fresh();
				S.binsEvents = [{ when: '2026-03-12T06:00:00.000Z', kind: 'trash' }];
				expect(binsLine(paintSentences())).not.toMatch(DASHES);
				S.binsEvents = [{ when: '2026-03-12T06:00:00.000Z', kind: 'trash & recycling' }];
				const two = binsLine(paintSentences());
				expect(two).not.toMatch(DASHES);
				expect(two).not.toBeNull();
			});

			it('prep: still open, bins and rain tomorrow', () => {
				fresh();
				putStates(
					haState('binary_sensor.test_front_door', 'on', { friendly_name: 'Front Door' }),
					haState('cover.test_garage_door', 'closed')
				);
				S.binsEvents = [{ when: '2026-03-12T06:00:00.000Z', kind: 'trash' }];
				S.daily = [forecast('2026-03-12T18:00:00Z', { precipitation_probability: 80, temperature: 50, templow: 40 })];
				const all = eveningPrep(paintSentences());
				expect(all).not.toBeNull();
				expect(all).not.toMatch(DASHES);
				// Two lines at most, so ask for each of the three pairs.
				const sets: (() => void)[] = [
					() => putStates(haState('binary_sensor.test_front_door', 'off')), // bins + rain
					() => (S.binsEvents = []) // rain only
				];
				for (const apply of sets) {
					apply();
					const t = eveningPrep(paintSentences());
					expect(t).not.toBeNull();
					expect(t).not.toMatch(DASHES);
				}
				S.daily = [];
				putStates(haState('binary_sensor.test_front_door', 'on', { friendly_name: 'Front Door' }));
				expect(eveningPrep(paintSentences())).not.toMatch(DASHES); // open door alone
				S.binsEvents = [{ when: '2026-03-12T06:00:00.000Z', kind: 'trash' }];
				putStates(haState('binary_sensor.test_front_door', 'off'));
				expect(eveningPrep(paintSentences())).not.toMatch(DASHES); // bins alone
			});

			it('night: until, later, snow, rain and windy', () => {
				fresh();
				const lines: (string | null)[] = [];
				S.hourly = [
					forecast('2026-03-11T19:00:00Z', { condition: 'rainy' }),
					forecast('2026-03-11T20:00:00Z', { condition: 'sunny' })
				];
				lines.push(nightCondition(paintSentences()));
				S.hourly = [
					forecast('2026-03-11T19:00:00Z', { condition: 'sunny' }),
					forecast('2026-03-11T22:00:00Z', { condition: 'lightning' }),
					forecast('2026-03-11T23:00:00Z', { condition: 'lightning' })
				];
				lines.push(nightCondition(paintSentences()));
				S.hourly = [forecast('2026-03-11T19:00:00Z', { condition: 'snowy' })];
				lines.push(nightCondition(paintSentences()));
				S.hourly = [];
				putStates(haState(HOME, 'sunny', { wind_gust_speed: 35 }));
				lines.push(nightCondition(paintSentences()));
				for (const l of lines) {
					expect(l).not.toBeNull();
					expect(l).not.toMatch(DASHES);
				}
				expect(lines[3]).toBe(language === 'en' ? 'Windy, gusts to 35' : 'Viento, ráfagas de 35');
			});
		});
	}

	it('keeps the same keys in both v2 tables', () => {
		expect(Object.keys(PAINT_SENTENCES.es).sort()).toEqual(Object.keys(PAINT_SENTENCES.en).sort());
	});

	it('reads the v2 table through layout, and the 1.x table through the 1.x keys', () => {
		setup({ now: NOW });
		putStates(haState(STATION, 'cloudy', { temperature: 40 }));
		S.binsEvents = [{ when: '2026-03-12T06:00:00.000Z', kind: 'trash & recycling' }];
		S.haOk = true;
		const vm = buildViewmodel();
		expect(vm.morning.bins).toBe('Bins out tonight — trash & recycling');
		expect(vm.layout.morning.bins).toBe('Bins out tonight: trash & recycling');
		expect(vm.morning.advice).toBe("Warm coat — it's 40° out.");
	});
});

describe('no dash anywhere in a populated layout or tiers (D18)', () => {
	/** Every string leaf of a value, with its path. */
	function strings(o: unknown, path = ''): { path: string; value: string }[] {
		if (typeof o === 'string') return [{ path, value: o }];
		if (Array.isArray(o)) return o.flatMap((v, i) => strings(v, `${path}[${i}]`));
		if (o && typeof o === 'object') {
			return Object.entries(o).flatMap(([k, v]) => strings(v, path ? `${path}.${k}` : k));
		}
		return [];
	}

	function populate(language: string): Viewmodel {
		setup({ now: NOW, config: { language } });
		putStates(
			haState(SENSOR, '47'),
			haState(STATION, 'rainy', { temperature: 60 }),
			haState(HOME, 'sunny', { temperature: 62, wind_gust_speed: 35 }),
			haState('sensor.test_outdoor_humidity', '38'),
			haState('sensor.test_outdoor_wind', '5', { unit_of_measurement: 'mph' }),
			haState('sensor.test_kitchen_temperature', '50.2'),
			haState('sensor.test_kitchen_humidity', '72'),
			haState('sensor.test_outdoor_aqi', '210'),
			haState('sensor.test_radon', '6.1'),
			haState('binary_sensor.test_leak_garage', 'on'),
			haState('binary_sensor.test_leak_meter', 'unavailable'),
			haState('sensor.test_co_upstairs', '40'),
			haState('binary_sensor.test_front_door', 'on', { friendly_name: 'Front Door' }),
			haState('cover.test_garage_door', 'open', { friendly_name: 'Garage' }),
			haState('sun.sun', 'above_horizon', { next_rising: '2026-03-12T12:41:00Z', next_setting: '2026-03-12T00:20:00Z' })
		);
		S.hourly = [forecast('2026-03-11T22:00:00Z', { condition: 'lightning', precipitation_probability: 90 })];
		S.daily = [forecast('2026-03-12T18:00:00Z', { templow: 33, temperature: 58, precipitation_probability: 80 })];
		S.binsEvents = [{ when: '2026-03-12T06:00:00.000Z', kind: 'trash & recycling' }];
		S.calToday = [calEvent('Test Practice', '2026-03-11T21:30:00Z')];
		S.calTomorrow = [calEvent('Test Early', '2026-03-12T14:30:00Z'), calEvent('Test Day', '2026-03-12', true)];
		S.nwsAlerts = [{ event: 'Test Warning', ends: '2026-03-11T23:00:00Z' }];
		S.haOk = true;
		S.statesFailures = 3; // offline: the ha_offline item is in the tiers too
		return buildViewmodel();
	}

	for (const language of ['en', 'es']) {
		it(`finds none in ${language}`, () => {
			const vm = populate(language);
			expect(vm.tiers.actNow[0].kind).toBe('ha_offline');
			expect(vm.tiers.emergency.length).toBeGreaterThan(0);
			expect(vm.tiers.actNow.length).toBeGreaterThan(3);
			expect(vm.layout.morning.advice).not.toBe('');
			expect(vm.layout.morning.bins).not.toBeNull();
			expect(vm.layout.evening.prep).not.toBeNull();
			expect(vm.layout.night.condition).not.toBeNull();
			const bad = [...strings(vm.layout, 'layout'), ...strings(vm.tiers, 'tiers')].filter(
				(s) => DASHES.test(s.value) && !/^[\u2014\u2013]$/.test(s.value)
			);
			expect(bad).toEqual([]);
		});
	}

	it('has no dash in the offline hero or the empty layout either', () => {
		for (const language of ['en', 'es']) {
			setup({ now: NOW, config: { language } });
			for (const l of [emptyLayout(), buildLayout(buildViewmodel(), buildViewmodel().ambient, { emergency: [], actNow: [] })]) {
				const bad = strings(l).filter((s) => DASHES.test(s.value) && !/^[\u2014\u2013]$/.test(s.value));
				expect(bad).toEqual([]);
			}
		}
	});

	it('paints the offline hero in both languages', () => {
		setup({ now: NOW });
		expect(offlinePaint()).toEqual({
			lines: [{ id: 'board_offline', text: 'No connection to the Sideboard server' }],
			more: null,
			classes: 'rows-1 long',
			rows: 1,
			longest: 37
		});
		expect(buildViewmodel().layout.offline).toEqual(offlinePaint());
		expect(emptyLayout().offline).toEqual(offlinePaint());
		setup({ now: NOW, config: { language: 'es' } });
		expect(offlinePaint().lines[0]).toEqual({
			id: 'board_offline',
			text: 'Sin conexión con el servidor de Sideboard'
		});
	});
});
