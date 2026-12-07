/**
 * Unit tests for the v3 LLM layer: deterministic digest filtering (next_event,
 * weekend/closed market gating, sensor hygiene, sun daytime window), key
 * scrubbing, strict fixed-slot validation, and hold-on-error behavior.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setConfig } from '#lib/server/config.ts';
import type { Config } from '#lib/types.ts';
import {
	buildDigest,
	buildMessages,
	chat,
	digestIds,
	getHeld,
	getModelStatus,
	resetModel,
	runOnce,
	scrub,
	validateComposition,
	type ChatMessage
} from '#lib/server/llm.ts';
import { resetHa } from '#lib/server/ha.ts';
import { resetViewmodel } from '#lib/server/viewmodel.ts';
import { S } from '#lib/server/state.ts';

const baseConfig = (): Config =>
	({
		port: 8090,
		haUrl: 'http://ha.test:8123',
		entities: {
			weather: 'weather.swadley_weather',
			outdoorWeather: null,
			sun: 'sun.sun',
			indoorTemp: 'sensor.kitchen_temperature',
			indoorHumidity: 'sensor.kitchen_humidity',
			outdoorTemp: 'sensor.acurite_5n1_b_2233_temperature',
			outdoorHumidity: null,
			outdoorWind: null,
			outdoorAqi: 'sensor.airnow_aqi',
			indoorAqi: 'sensor.kitchen_aqi',
			energyToday: 'sensor.energy_today',
			waterToday: null,
			gasTotal: null,
			familyCalendar: 'calendar.steve_stacey',
			binsSource: null,
			schoolLunchCalendar: null,
			nwsAlertEntity: null,
			leakSensors: ['binary_sensor.basement_water_leak_sensor_safety'],
			coSensors: [],
			smokeSensors: [],
			radonSensor: null,
			doorSensors: [],
			garageDoors: [],
			birdnetSensor: null,
			commuteSensor: null,
			workdaySensor: null,
			commutePresence: null
		},
		places: {},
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
		indoorTempLow: null,
		sensorSilentHours: null,
		maxAlerts: 3,
		birdMaxAgeHours: 12,
		rainProbThreshold: 40,
		gasThermsPerFt3: 0.01037,
		uiScale: 1,
		language: null,
		timeFormat: 'auto',
		nws: { enabled: true, userAgent: 'test' },
		llm: {
			entities: [
				'sensor.kitchen_temperature',
				'sensor.airnow_aqi',
				'sensor.yahoofinance_gspc',
				'sensor.waze_zeppelin_station',
				'sensor.smart_electric_meter_power',
				'sensor.water_meter_10550481_temperature_2',
				'cover.garage_door',
				'binary_sensor.front_door_contact'
			],
			url: 'https://ollama.test/api/chat',
			apiKey: 'test-key-123',
			model: 'glm-test',
			intervalMin: 15,
			timeoutS: 45,
			context: 'We ski. Snow matters.'
		}
	}) as unknown as Config;

const mkEnt = (entity_id: string, state: string, attributes: Record<string, unknown> = {}) => ({
	entity_id,
	state,
	attributes,
	last_changed: '2026-11-29T18:00:00Z',
	last_updated: '2026-11-29T18:00:00Z',
	last_reported: '2026-11-29T18:00:00Z'
});

beforeEach(() => {
	delete process.env.SIDEBOARD_CONFIG;
	delete process.env.SIDEBOARD_NOW;
	setConfig(baseConfig());
});

afterEach(() => {
	resetModel();
	resetHa();
	delete process.env.SIDEBOARD_CONFIG;
	delete process.env.SIDEBOARD_NOW;
	setConfig(baseConfig());
	resetViewmodel();
	S.calToday = [];
	S.calTomorrow = [];
	S.entities = {};
});

describe('digest', () => {
	it('uses the configured entity list', () => {
		expect(digestIds()).toContain('sensor.kitchen_temperature');
		expect(digestIds()).toContain('sensor.yahoofinance_gspc');
	});

	it('computes next_event in code from upcoming timed events only', () => {
		const t = Date.now();
		S.calToday = [
			{ summary: 'Past thing', startISO: new Date(t - 3600_000).toISOString(), allDay: false, start: new Date(t - 3600_000) },
			{ summary: 'Stacey yoga', startISO: new Date(t + 90 * 60_000).toISOString(), allDay: false, start: new Date(t + 90 * 60_000) },
			{ summary: 'Film screening', startISO: new Date(t + 8 * 3600_000).toISOString(), allDay: false, start: new Date(t + 8 * 3600_000) },
			{ summary: 'All day thing', startISO: '2026-11-29', allDay: true, start: new Date('2026-11-29T00:00:00') }
		];
		const d = buildDigest(['leak: none active']);
		expect(d.next_event?.summary).toBe('Stacey yoga');
		expect(d.safety).toEqual(['leak: none active']);
		expect(d.events_today.find((e) => e.summary === 'Film screening')?.upcoming).toBe(true);
		expect(d.events_today.find((e) => e.summary === 'Past thing')?.upcoming).toBe(false);
	});

	it('excludes markets on weekends and when market is closed with a stale tick', () => {
		// Sunday Nov 29, 2026 11:30 MT
		process.env.SIDEBOARD_NOW = '2026-11-29T18:30:00Z';
		S.entities = {
			'sensor.yahoofinance_gspc': mkEnt('sensor.yahoofinance_gspc', '7297.5', {
				friendly_name: 'S&P 500',
				marketState: 'CLOSED',
				regularMarketTime: '2026-11-27T11:38:39-07:00',
				regularMarketChange: 114.7,
				regularMarketChangePercent: 1.6
			})
		};
		const sun = buildDigest([]);
		expect(sun.day_of_week).toBe('Sunday');
		expect(sun.is_weekend).toBe(true);
		expect(sun.markets_open).toBe(false);
		expect(sun.markets).toEqual([]);
		expect(sun.entities.some((e) => e.id.includes('yahoofinance'))).toBe(false);

		// Monday morning before open (last tick still Friday)
		process.env.SIDEBOARD_NOW = '2026-11-30T14:00:00Z';
		const monPre = buildDigest([]);
		expect(monPre.is_weekend).toBe(false);
		expect(monPre.markets).toEqual([]);
	});

	it('includes markets on a trading weekday when REGULAR or traded today', () => {
		// Monday Nov 30, 2026 11:00 MT
		process.env.SIDEBOARD_NOW = '2026-11-30T18:00:00Z';
		S.entities = {
			'sensor.yahoofinance_gspc': mkEnt('sensor.yahoofinance_gspc', '7310.0', {
				friendly_name: 'S&P 500',
				marketState: 'REGULAR',
				regularMarketTime: '2026-11-30T10:55:00-07:00',
				regularMarketChange: 12.5,
				regularMarketChangePercent: 0.17
			})
		};
		const d = buildDigest([]);
		expect(d.markets_open).toBe(true);
		expect(d.markets).toEqual([
			{ name: 'S&P 500', value: '7310.0', change: '+12.50', change_pct: '+0.17%', state: 'REGULAR' }
		]);
		// Never duplicated into entities.
		expect(d.entities.some((e) => e.id.includes('yahoofinance'))).toBe(false);
	});

	it('filters noise: rounds floats, drops meter wrap glitch, water-pipe temp, weekend commute, closed doors', () => {
		process.env.SIDEBOARD_NOW = '2026-11-29T18:30:00Z'; // Sunday
		S.entities = {
			'sensor.kitchen_temperature': mkEnt('sensor.kitchen_temperature', '62.8000001', {
				friendly_name: 'Kitchen Temperature',
				unit_of_measurement: '°F'
			}),
			'sensor.waze_zeppelin_station': mkEnt('sensor.waze_zeppelin_station', '14.36', {
				friendly_name: 'Waze Zeppelin Station',
				unit_of_measurement: 'min'
			}),
			'sensor.smart_electric_meter_power': mkEnt('sensor.smart_electric_meter_power', '42934366', {
				friendly_name: 'Smart Electric Meter Power',
				unit_of_measurement: 'W'
			}),
			'sensor.water_meter_10550481_temperature_2': mkEnt('sensor.water_meter_10550481_temperature_2', '55.4', {
				friendly_name: 'Water Meter Temperature',
				unit_of_measurement: '°F'
			}),
			'cover.garage_door': mkEnt('cover.garage_door', 'open', { friendly_name: 'Garage Door' }),
			'binary_sensor.front_door_contact': mkEnt('binary_sensor.front_door_contact', 'off', { friendly_name: 'Front Door' })
		};
		const d = buildDigest([]);
		expect(d.entities.find((e) => e.id === 'sensor.kitchen_temperature')?.state).toBe('63');
		expect(d.entities.find((e) => e.id === 'sensor.waze_zeppelin_station')).toBeUndefined();
		expect(d.entities.find((e) => e.id === 'sensor.smart_electric_meter_power')).toBeUndefined();
		expect(d.entities.find((e) => e.id === 'sensor.water_meter_10550481_temperature_2')).toBeUndefined();
		expect(d.doors_open).toEqual(['Garage Door']);
	});

	it('flags daytime from 15 min after sunrise to 15 min before sunset, handling next_rising being tomorrow', () => {
		const t = Date.now();
		const mk = (riseOffsetMs: number, setOffsetMs: number) => {
			S.entities = {
				'sun.sun': mkEnt('sun.sun', 'above_horizon', {
					next_rising: new Date(t + riseOffsetMs).toISOString(),
					next_setting: new Date(t + setOffsetMs).toISOString()
				})
			};
		};
		mk(16 * 3600_000, 6 * 3600_000);
		expect(buildDigest([]).sun.light_window).toBe(true);
		mk(16 * 3600_000, 10 * 60_000);
		expect(buildDigest([]).sun.light_window).toBe(false);
		mk(-5 * 60_000, 8 * 3600_000);
		expect(buildDigest([]).sun.light_window).toBe(false);
	});

	it('buildMessages puts the system prompt first and the digest as JSON second', () => {
		const d = buildDigest([]);
		const m = buildMessages(d);
		expect(m[0].role).toBe('system');
		expect(m[0].content).toContain('digest.markets');
		expect(JSON.parse(m[1].content).day_of_week).toBeTruthy();
	});
});

describe('chat', () => {
	it('sends the key only in the Authorization header and reads message.content', async () => {
		let seenHeaders: Record<string, string> = {};
		let seenBody = '';
		const fake = (async (_url: unknown, init: { headers: Record<string, string>; body: string }) => {
			seenHeaders = init.headers;
			seenBody = init.body;
			return new Response(JSON.stringify({ message: { content: '{}' } }), { status: 200 });
		}) as unknown as typeof fetch;
		const out = await chat(
			{ url: 'https://m.test/chat', key: 'k123', model: 'm', timeoutMs: 1000 },
			[{ role: 'system', content: 's' }] as ChatMessage[],
			fake
		);
		expect(out).toBe('{}');
		expect(seenHeaders.Authorization).toBe('Bearer k123');
		expect(seenBody).not.toContain('k123');
	});

	it('scrubs the key out of error messages', async () => {
		const fake = (async () => {
			throw new Error('request failed with key k123 in header');
		}) as unknown as typeof fetch;
		await expect(
			chat({ url: 'https://m.test', key: 'k123', model: 'm', timeoutMs: 1000 }, [], fake)
		).rejects.toThrow(/failed/);
		await expect(
			chat({ url: 'https://m.test', key: 'k123', model: 'm', timeoutMs: 1000 }, [], fake)
		).rejects.not.toThrow(/k123/);
	});
});

describe('validateComposition', () => {
	it('accepts hero + focus + up to 3 labeled stats', () => {
		const c = validateComposition({
			hero: { label: 'Outside', value: '48°', sub: 'Sunny, high 48°' },
			focus: { label: 'Next up', head: '4:00 PM Film screening', sub: "Johnathan's screening" },
			stats: [
				{ label: 'Kitchen', value: '63°', note: '17% dry' },
				{ label: 'Copper Mtn', value: '67 min', note: 'Drive time' }
			],
			footer: 'Sunset 4:42 PM'
		});
		expect(c?.hero.label).toBe('Outside');
		expect(c?.focus?.head).toBe('4:00 PM Film screening');
		expect(c?.stats).toHaveLength(2);
	});

	it('requires labels on hero, focus, and every stat, and rejects >3 stats or bare times', () => {
		expect(validateComposition({ hero: { label: '', value: '48°', sub: '' } })).toBeNull();
		expect(validateComposition({ hero: { label: 'Next', value: '4:00', sub: '' } })).toBeNull();
		expect(
			validateComposition({
				hero: { label: 'Outside', value: '48°', sub: '' },
				focus: { label: '', head: 'Film', sub: '' }
			})
		).toBeNull();
		expect(
			validateComposition({
				hero: { label: 'Outside', value: '48°', sub: '' },
				focus: { label: 'Next up', head: '4:00 PM', sub: '' }
			})
		).toBeNull();
		expect(
			validateComposition({
				hero: { label: 'Outside', value: '48°', sub: '' },
				stats: [{ label: '', value: '63°', note: '' }]
			})
		).toBeNull();
		expect(
			validateComposition({
				hero: { label: 'Outside', value: '48°', sub: '' },
				stats: [
					{ label: 'A', value: '1', note: '' },
					{ label: 'B', value: '2', note: '' },
					{ label: 'C', value: '3', note: '' },
					{ label: 'D', value: '4', note: '' }
				]
			})
		).toBeNull();
	});

	it('caps field lengths to fixed wall budgets and strips entity ids', () => {
		const c = validateComposition({
			hero: { label: 'Outside temperature right now', value: 'SNOW TONIGHT VERY LONG', sub: 'Check sensor.kitchen_temperature today' },
			focus: null,
			stats: [{ label: 'Kitchen temperature sensor', value: '63° and 17% humidity', note: 'Very dry indoor air right now' }],
			footer: 'x'.repeat(100)
		});
		expect(c?.hero.label.length).toBeLessThanOrEqual(18);
		expect(c?.hero.value.length).toBeLessThanOrEqual(10);
		expect(c?.hero.sub).not.toContain('sensor.kitchen_temperature');
		expect(c?.stats[0].value.length).toBeLessThanOrEqual(12);
		expect(c?.footer.length).toBeLessThanOrEqual(64);
	});
});

describe('runOnce', () => {
	it('holds a good composition and reports live', async () => {
		const good = async () =>
			JSON.stringify({ hero: { label: 'Weather', value: 'SNOW', sub: 'Tonight' }, focus: null, stats: [], footer: '' });
		const r = await runOnce([], good as typeof chat);
		expect(r.ok).toBe(true);
		expect(getHeld()?.composition.hero.value).toBe('SNOW');
		expect(getModelStatus().state).toBe('live');
	});

	it('a failed call sets error and keeps the last held composition, scrubbed', async () => {
		const good = async () =>
			JSON.stringify({ hero: { label: 'Weather', value: 'RAIN', sub: '' }, focus: null, stats: [], footer: '' });
		await runOnce([], good as typeof chat);
		const bad = async () => {
			throw new Error('boom with test-key-123');
		};
		const r = await runOnce([], bad as typeof chat);
		expect(r.ok).toBe(false);
		expect(r.error).not.toContain('test-key-123');
		expect(getModelStatus().state).toBe('error');
		expect(getHeld()?.composition.hero.value).toBe('RAIN');
	});

	it('an invalid answer is an error, not a hold', async () => {
		const junk = async () => 'not json at all';
		expect((await runOnce([], junk as typeof chat)).ok).toBe(false);
		expect(getHeld()).toBeNull();
	});
});

describe('scrub', () => {
	it('replaces the key and tokens', () => {
		expect(scrub('Bearer test-key-123 failed', ['test-key-123'])).toBe('Bearer *** failed');
	});
});
