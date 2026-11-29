/**
 * Unit tests for the v3 LLM layer, trimmed to what actually guards the board:
 * digest shape (next_event computed in code, markets, sun window, safety lines),
 * the prompt's next-event rule, key scrubbing on the wire and in errors, answer
 * validation, and hold-on-error behavior. No real model, no real HA.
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
			entities: ['sensor.kitchen_temperature', 'sensor.airnow_aqi', 'sensor.yahoofinance_gspc'],
			url: 'https://ollama.test/api/chat',
			apiKey: 'test-key-123',
			model: 'glm-test',
			intervalMin: 15,
			timeoutS: 45,
			context: 'We ski. Snow matters.'
		}
	}) as unknown as Config;

beforeEach(() => {
	delete process.env.SIDEBOARD_CONFIG;
	setConfig(baseConfig());
});

afterEach(() => {
	resetModel();
	resetHa();
	delete process.env.SIDEBOARD_CONFIG;
	setConfig(baseConfig());
	resetViewmodel();
	S.calToday = [];
	S.calTomorrow = [];
	S.entities = {};
});

describe('digest', () => {
	it('uses the configured entity list', () => {
		expect(digestIds()).toEqual([
			'sensor.kitchen_temperature',
			'sensor.airnow_aqi',
			'sensor.yahoofinance_gspc'
		]);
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
		const film = d.events_today.find((e) => e.summary === 'Film screening');
		expect(film?.upcoming).toBe(true);
		expect(film?.at).toBeTruthy();
		const past = d.events_today.find((e) => e.summary === 'Past thing');
		expect(past?.upcoming).toBe(false);
	});

	it('carries market snapshots with change from attributes', () => {
		S.entities = {
			'sensor.yahoofinance_gspc': {
				entity_id: 'sensor.yahoofinance_gspc',
				state: '7297.5',
				attributes: { friendly_name: 'S&P 500', regularMarketChange: 12.4, regularMarketChangePercent: 0.17 },
				last_changed: '2026-11-29T09:00:00Z',
				last_updated: '2026-11-29T09:00:00Z',
				last_reported: '2026-11-29T09:00:00Z'
			}
		};
		const d = buildDigest([]);
		expect(d.markets).toEqual([
			{ name: 'S&P 500', value: '7297.5', change: '+12.40', change_pct: '+0.17%' }
		]);
	});

	it('flags daytime from 15 min after sunrise to 15 min before sunset, handling next_rising being tomorrow', () => {
		const t = Date.now();
		const mk = (riseOffsetMs: number, setOffsetMs: number) => {
			S.entities = {
				'sun.sun': {
					entity_id: 'sun.sun',
					state: 'above_horizon',
					attributes: {
						next_rising: new Date(t + riseOffsetMs).toISOString(),
						next_setting: new Date(t + setOffsetMs).toISOString()
					},
					last_changed: '',
					last_updated: '',
					last_reported: ''
				}
			};
		};
		// next_rising is tomorrow, next_setting is today: today's sunrise is next_rising minus a day.
		mk(16 * 3600_000, 6 * 3600_000); // sunrise today was 8h ago, sunset in 6h
		expect(buildDigest([]).sun.light_window).toBe(true);
		mk(16 * 3600_000, 10 * 60_000); // sunset in 10 min: inside the dark edge
		expect(buildDigest([]).sun.light_window).toBe(false);
		mk(-5 * 60_000, 8 * 3600_000); // sunrise was 5 min ago (previous day value): dark edge
		expect(buildDigest([]).sun.light_window).toBe(false);
	});

	it('buildMessages puts the system prompt first and the digest as JSON second', () => {
		const d = buildDigest([]);
		const m = buildMessages(d);
		expect(m[0].role).toBe('system');
		expect(m[0].content).toContain('never as "now"');
		expect(JSON.parse(m[1].content).next_event).toBeDefined();
	});
});

describe('chat', () => {
	it('sends the key only in the Authorization header and reads message.content', async () => {
		let seenHeaders: Record<string, string> = {};
		let seenBody = '';
		const fake = (async (_url: unknown, init: { headers: Record<string, string>; body: string }) => {
			seenHeaders = init.headers;
			seenBody = init.body;
			return new Response(JSON.stringify({ message: { content: '{"cards":[]}' } }), { status: 200 });
		}) as unknown as typeof fetch;
		const out = await chat(
			{ url: 'https://m.test/chat', key: 'k123', model: 'm', timeoutMs: 1000 },
			[{ role: 'system', content: 's' }] as ChatMessage[],
			fake
		);
		expect(out).toBe('{"cards":[]}');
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
	it('accepts one hero plus stats', () => {
		const c = validateComposition({
			cards: [
				{ role: 'hero', head: '10:30', sub: 'Stacey yoga', label: '' },
				{ role: 'stat', head: '34F', sub: '', label: 'Outside' }
			],
			footer: ''
		});
		expect(c?.cards).toHaveLength(2);
	});
	it('rejects two heroes, empty head, unknown role, too many cards', () => {
		expect(validateComposition({ cards: [{ role: 'hero', head: 'A' }, { role: 'hero', head: 'B' }] })).toBeNull();
		expect(validateComposition({ cards: [{ role: 'hero', head: '' }] })).toBeNull();
		expect(validateComposition({ cards: [{ role: 'weird', head: 'A' }] })).toBeNull();
		expect(validateComposition({ cards: Array.from({ length: 6 }, () => ({ role: 'line', head: 'x' })) })).toBeNull();
		expect(validateComposition({ cards: [] })).toBeNull();
	});
	it('rejects a bare time as a non-hero head with no sub or label', () => {
		expect(validateComposition({ cards: [{ role: 'stat', head: '4:00', sub: '', label: 'Film' }] })).not.toBeNull();
		expect(validateComposition({ cards: [{ role: 'line', head: '4:00', sub: '', label: '' }] })).toBeNull();
		expect(validateComposition({ cards: [{ role: 'stat', head: '4:00', sub: '', label: '' }] })).toBeNull();
		expect(validateComposition({ cards: [{ role: 'hero', head: '4:00', sub: 'Film screening', label: '' }] })).not.toBeNull();
	});
	it('reads fill and defaults to roomy', () => {
		const base = { cards: [{ role: 'hero', head: 'SNOW', sub: '', label: '' }], footer: '' };
		expect(validateComposition(base)?.fill).toBe('roomy');
		expect(validateComposition({ ...base, fill: 'full' })?.fill).toBe('full');
		expect(validateComposition({ ...base, fill: 'tight' })?.fill).toBe('tight');
		expect(validateComposition({ ...base, fill: 'bogus' })?.fill).toBe('roomy');
	});
	it('caps head lengths at what fits the fixed wall', () => {
		const long = 'Next 4:00 Film screening and more text beyond the cap';
		const c = validateComposition({ cards: [{ role: 'line', head: long, sub: '', label: '' }], footer: '' });
		expect(c?.cards[0].head.length).toBeLessThanOrEqual(40);
		const hero = validateComposition({ cards: [{ role: 'hero', head: 'SNOW TONIGHT LONG', sub: '', label: '' }], footer: '' });
		expect(hero?.cards[0].head.length).toBeLessThanOrEqual(12);
	});
});

describe('runOnce', () => {
	it('holds a good composition and reports live', async () => {
		const good = async () =>
			JSON.stringify({ cards: [{ role: 'hero', head: 'SNOW', sub: 'tonight', label: '' }], footer: '' });
		const r = await runOnce([], good as typeof chat);
		expect(r.ok).toBe(true);
		expect(getHeld()?.composition.cards[0].head).toBe('SNOW');
		expect(getModelStatus().state).toBe('live');
	});
	it('a failed call sets error and keeps the last held composition, scrubbed', async () => {
		const good = async () => JSON.stringify({ cards: [{ role: 'hero', head: 'RAIN', sub: '', label: '' }], footer: '' });
		await runOnce([], good as typeof chat);
		const bad = async () => {
			throw new Error('boom with test-key-123');
		};
		const r = await runOnce([], bad as typeof chat);
		expect(r.ok).toBe(false);
		expect(r.error).not.toContain('test-key-123');
		expect(getModelStatus().state).toBe('error');
		expect(getHeld()?.composition.cards[0].head).toBe('RAIN');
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
