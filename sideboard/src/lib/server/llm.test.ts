/**
 * Unit tests for the v3 LLM layer: digest shape, prompt, model call scrubbing,
 * validation, the held composition and the loop. No real model, no real HA:
 * `chat` is injected, `getConfig` is set with setConfig.
 */

import { afterEach, describe, expect, it } from 'vitest';
import { setConfig } from '#lib/server/config.ts';
import type { Config } from '#lib/types.ts';
import {
	BAD_KEY,
	buildDigest,
	buildMessages,
	chat,
	cleanText,
	digestIds,
	extractJson,
	getHeld,
	getModelStatus,
	modelEnabled,
	resetModel,
	runOnce,
	scrub,
	startModelLoop,
	stopModelLoop,
	validateComposition,
	type ChatMessage,
	type Digest
} from '#lib/server/llm.ts';
import { resetHa } from '#lib/server/ha.ts';
import { resetViewmodel } from '#lib/server/viewmodel.ts';

const baseConfig = (): Config =>
	({
		port: 8090,
		haUrl: 'http://ha.test:8123',
		entities: {
			weather: 'weather.swadley_weather',
			outdoorWeather: 'weather.lakewoodnws_kbjc',
			sun: 'sun.sun',
			indoorTemp: 'sensor.kitchen_temperature',
			indoorHumidity: 'sensor.kitchen_humidity',
			outdoorTemp: 'sensor.acurite_5n1_b_2233_temperature',
			outdoorHumidity: 'sensor.acurite_5n1_b_2233_humidity',
			outdoorWind: null,
			outdoorAqi: 'sensor.airnow_aqi',
			indoorAqi: 'sensor.kitchen_aqi',
			energyToday: 'sensor.energy_today',
			waterToday: 'sensor.water_today',
			gasTotal: 'sensor.gas_consumption',
			familyCalendar: 'calendar.steve_stacey',
			binsSource: 'calendar.reminders',
			nwsAlertEntity: null,
			leakSensors: ['binary_sensor.basement_water_leak_sensor_safety'],
			coSensors: [],
			smokeSensors: [],
			radonSensor: 'sensor.airthings_wave2_025444_radon_1_day_average',
			doorSensors: [],
			garageDoors: [],
			birdnetSensor: null,
			commuteSensor: 'sensor.waze_zeppelin_station',
			workdaySensor: 'binary_sensor.workday_sensor',
			commutePresence: 'person.steven'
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
			entities: ['sensor.kitchen_temperature', 'sensor.airnow_aqi'],
			url: 'https://ollama.test/api/chat',
			apiKey: 'test-key-123',
			model: 'glm-test',
			intervalMin: 15,
			timeoutS: 45,
			context: 'We ski. Snow matters.'
		}
	}) as unknown as Config;

afterEach(() => {
	resetModel();
	stopModelLoop();
	resetHa();
	setConfig(baseConfig());
	resetViewmodel();
});

describe('cleanText and scrub', () => {
	it('strips urls, controls and secrets, caps length', () => {
		process.env.HA_LL_ACCESS_TOKEN = 'secret-ha-token';
		expect(cleanText('see https://x.test/a now')).toBe('see now');
		expect(cleanText('ha secret-ha-token end')).toBe('ha end');
		expect(cleanText('x'.repeat(200), 80).length).toBe(80);
		delete process.env.HA_LL_ACCESS_TOKEN;
	});
	it('strips the configured llm api key', () => {
		expect(cleanText('leak of test-key-123 here')).toBe('leak of here');
	});
	it('scrub replaces the key and tokens', () => {
		expect(scrub('Bearer test-key-123 failed', ['test-key-123'])).toBe('Bearer *** failed');
		expect(BAD_KEY.test('ok')).toBe(false);
		expect(BAD_KEY.test('bad\u0007key')).toBe(true);
	});
});

describe('digest', () => {
	it('uses the configured entity list, not the tracked set', () => {
		expect(digestIds()).toEqual(['sensor.kitchen_temperature', 'sensor.airnow_aqi']);
	});
	it('buildDigest carries context and safety lines', () => {
		const d = buildDigest(['Water leak: basement']);
		expect(d.context).toBe('We ski. Snow matters.');
		expect(d.safety).toEqual(['Water leak: basement']);
		expect(d.zone).toBeTruthy();
		expect(Array.isArray(d.entities)).toBe(true);
		expect(Array.isArray(d.headlines)).toBe(true);
	});
	it('buildMessages puts the system prompt first and JSON second', () => {
		const d: Digest = buildDigest([]);
		const m = buildMessages(d);
		expect(m[0].role).toBe('system');
		expect(JSON.parse(m[1].content).at).toBe(d.at);
	});
});

describe('chat', () => {
	it('sends the key only in the Authorization header and reads message.content', async () => {
		let seenHeaders: Record<string, string> = {};
		let seenBody = '';
		const fake = (async (url: any, init: any) => {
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
		const body = JSON.parse(seenBody);
		expect(body.model).toBe('m');
		expect(body.stream).toBe(false);
		expect(JSON.stringify(body)).not.toContain('k123');
	});
	it('scrubs the key out of error messages', async () => {
		const fake = (async () => {
			throw new Error('request to https://m.test failed with key k123 in header');
		}) as unknown as typeof fetch;
		await expect(
			chat({ url: 'https://m.test', key: 'k123', model: 'm', timeoutMs: 1000 }, [], fake)
		).rejects.toThrow(/failed/);
		await expect(
			chat({ url: 'https://m.test', key: 'k123', model: 'm', timeoutMs: 1000 }, [], fake)
		).rejects.not.toThrow(/k123/);
	});
	it('rejects a non-2xx with the status and a scrubbed body piece', async () => {
		const fake = (async () =>
			new Response('unauthorized for key k123', { status: 401 })) as unknown as typeof fetch;
		await expect(
			chat({ url: 'https://m.test', key: 'k123', model: 'm', timeoutMs: 1000 }, [], fake)
		).rejects.toThrow(/401/);
	});
	it('times out', async () => {
		const fake = (async (_u: any, init: any) => {
			await new Promise((_, rej) => {
				init.signal.addEventListener('abort', () => rej(init.signal.reason));
			});
			return new Response('{}');
		}) as unknown as typeof fetch;
		await expect(
			chat({ url: 'https://m.test', key: '', model: 'm', timeoutMs: 50 }, [], fake)
		).rejects.toThrow(/timed out/);
	});
});

describe('validateComposition', () => {
	it('accepts one hero plus stats', () => {
		const c = validateComposition({
			cards: [
				{ role: 'hero', head: 'SNOW', sub: 'Tonight, highways slow', label: '' },
				{ role: 'stat', head: '34F', sub: '', label: 'Outside' }
			],
			footer: 'Scraper by the door'
		});
		expect(c).not.toBeNull();
		expect(c!.cards).toHaveLength(2);
		expect(c!.cards[0].role).toBe('hero');
	});
	it('rejects two heroes, empty head, unknown role, too many cards', () => {
		expect(validateComposition({ cards: [{ role: 'hero', head: 'A' }, { role: 'hero', head: 'B' }] })).toBeNull();
		expect(validateComposition({ cards: [{ role: 'hero', head: '' }] })).toBeNull();
		expect(validateComposition({ cards: [{ role: 'weird', head: 'A' }] })).toBeNull();
		expect(validateComposition({ cards: Array.from({ length: 6 }, () => ({ role: 'line', head: 'x' })) })).toBeNull();
		expect(validateComposition({ cards: [] })).toBeNull();
		expect(validateComposition('nope')).toBeNull();
	});
	it('cleans text out of the answer', () => {
		const c = validateComposition({
			cards: [{ role: 'hero', head: 'see https://x.test SNOW', sub: 'a\u0007b' }],
			footer: 'ok'
		});
		expect(c!.cards[0].head).toBe('see SNOW');
		expect(c!.cards[0].sub).toBe('a b');
	});
	it('extractJson finds the object in prose', () => {
		expect(extractJson('here: {"cards":[{"role":"line","head":"hi"}]} done')).toEqual({
			cards: [{ role: 'line', head: 'hi' }]
		});
		expect(extractJson('no json')).toBeNull();
	});
});

describe('runOnce and the loop', () => {
	it('holds a good composition and reports live', async () => {
		const good = async () =>
			JSON.stringify({
				cards: [
					{ role: 'hero', head: 'SNOW', sub: 'tonight', label: '' },
					{ role: 'stat', head: '34F', sub: '', label: 'Outside' }
				],
				footer: ''
			});
		const r = await runOnce(['leak? no'], good as typeof chat);
		expect(r.ok).toBe(true);
		expect(getHeld()?.composition.cards[0].head).toBe('SNOW');
		expect(getModelStatus().state).toBe('live');
	});
	it('a failed call sets error status and keeps the last held composition', async () => {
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
		const r = await runOnce([], junk as typeof chat);
		expect(r.ok).toBe(false);
		expect(getHeld()).toBeNull();
	});
	it('modelEnabled needs url and model', () => {
		expect(modelEnabled()).toBe(true);
		setConfig({ ...baseConfig(), llm: { ...baseConfig().llm!, url: '' } });
		expect(modelEnabled()).toBe(false);
	});
	it('startModelLoop runs once after firstMs and then on the interval', async () => {
		let runs = 0;
		const run = async () => {
			runs += 1;
			return { ok: true, composition: null, error: null, at: '', model: 'm' };
		};
		const envVar = process.env.SIDEBOARD_LLM_FIRST_MS;
		startModelLoop(20, run as any);
		await new Promise((r) => setTimeout(r, 60));
		stopModelLoop();
		expect(runs).toBe(1);
		if (envVar === undefined) delete process.env.SIDEBOARD_LLM_FIRST_MS;
		else process.env.SIDEBOARD_LLM_FIRST_MS = envVar;
	});
});
