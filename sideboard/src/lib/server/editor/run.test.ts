import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetMemory, M, liveHeldPick } from '#lib/server/editor/memory.ts';
import { resetFiles } from '#lib/server/editor/files.ts';
import { resetDirs, runEditor } from '#lib/server/editor/run.ts';
import { SYSTEM_PROMPT } from '#lib/server/editor/prompt.ts';
import { S, trackedIds } from '#lib/server/state.ts';
import { calEvent, forecast, haState, putStates, setup, teardown } from '#lib/server/test-helpers.ts';
import type { Tiers } from '#lib/types.ts';

const NOW = '2026-03-11T19:00:00Z';
const KEY = 'test-key-abc123XYZ';
const MOCK = fileURLToPath(new URL('../../../../test/mock-model.mjs', import.meta.url));

let child: ChildProcess;
let base: string; // http://127.0.0.1:<port>

interface Seen {
	count: number;
	mode: string;
	requests: { authorization: string | null; body: { model: string; stream: boolean; messages: { role: string; content: string }[]; options: Record<string, unknown> } }[];
}
const seen = async (): Promise<Seen> => (await fetch(`${base}/__mock/requests`)).json() as Promise<Seen>;
const mode = (m: string) => fetch(`${base}/__mock/mode`, { method: 'POST', body: JSON.stringify({ mode: m }) });

beforeAll(async () => {
	child = spawn(process.execPath, [MOCK, '--port', '0'], { stdio: ['ignore', 'pipe', 'inherit'] });
	base = await new Promise<string>((resolve, reject) => {
		const t = setTimeout(() => reject(new Error('mock model did not start')), 10_000);
		child.stdout!.on('data', (d: Buffer) => {
			const m = /ready: .*(http:\/\/127\.0\.0\.1:\d+)\//.exec(String(d));
			if (m) {
				clearTimeout(t);
				resolve(m[1]);
			}
		});
		child.on('error', reject);
	});
});
afterAll(() => {
	child.kill('SIGTERM');
});

let dirs: string;
let logs: string[];

function populate(over: Record<string, unknown> = {}) {
	setup({
		now: NOW,
		config: {
			editorMode: 'shadow',
			editorUrl: `${base}/api/chat`,
			editorModel: 'test-model:1b',
			editorApiKey: KEY,
			newsFeeds: ['event.test_headlines'],
			...over
		}
	});
	resetMemory();
	resetFiles();
	resetDirs();
	putStates(
		haState('weather.test_home', 'partlycloudy', { temperature: 61 }),
		haState('sensor.test_outdoor_temperature', '57', { unit_of_measurement: '\u00b0F' }),
		haState('sensor.test_kitchen_temperature', '68', { unit_of_measurement: '\u00b0F' }),
		haState('event.test_headlines', '2026-03-11T18:40:00+00:00', { title: 'Test town council approves new library hours' })
	);
	S.haOk = true;
	S.lastStatesOkMs = Date.parse(NOW);
	S.hourly = [forecast('2026-03-11T22:00:00Z', { precipitation_probability: 70, condition: 'rainy' })];
	S.calToday = [calEvent('Dentist appointment', '2026-03-11T21:30:00Z')];
}

const NO_TIERS = (): Tiers => ({ emergency: [], actNow: [] });
const lines = (): string[] => fs.readFileSync(path.join(dirs, 'data', 'editions.jsonl'), 'utf8').trimEnd().split('\n');

beforeEach(async () => {
	dirs = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'editor-run-'));
	process.env.SIDEBOARD_CONFIG_DIR = path.join(dirs, 'config');
	process.env.SIDEBOARD_DATA_DIR = path.join(dirs, 'data');
	await fetch(`${base}/__mock/reset`, { method: 'POST' });
	await mode('pick');
	populate();
	logs = [];
	for (const m of ['log', 'error'] as const) {
		vi.spyOn(console, m).mockImplementation((...a: unknown[]) => void logs.push(a.map(String).join(' ')));
	}
});
afterEach(() => {
	vi.restoreAllMocks();
	delete process.env.SIDEBOARD_CONFIG_DIR;
	delete process.env.SIDEBOARD_DATA_DIR;
	delete process.env.SIDEBOARD_EDITOR_TIMEOUT_MS;
	resetDirs();
	teardown();
	fs.rmSync(dirs, { recursive: true, force: true });
});

describe('a run that works', () => {
	it('asks once, validates, holds the pick, and logs one line', async () => {
		const r = await runEditor({ tiers: NO_TIERS });
		expect(r).toMatchObject({ mode: 'shadow', model: 'test-model:1b', skipped: false, valid: true, why: 'Worth a line right now' });
		expect(r.pick).toMatchObject({ id: 'weather:now', text: 'Take an umbrella today', minutes: 60, kind: 'weather', until: '2026-03-11T20:00:00.000Z' });
		expect(r.candidates.length).toBeGreaterThan(2);
		expect(r.ms).toBeGreaterThanOrEqual(0);
		expect(r.time).toBe('2026-03-11T19:00:00.000Z');
		expect((await seen()).count).toBe(1);
		expect(M.held).toEqual(r.pick);
		expect(lines()).toHaveLength(1);
		expect(JSON.parse(lines()[0])).toEqual(r);
	});

	it('sends the Ollama chat shape: model, stream false, two messages, temperature 0.2, no format', async () => {
		await runEditor({ tiers: NO_TIERS });
		const [req] = (await seen()).requests;
		expect(Object.keys(req.body).sort()).toEqual(['messages', 'model', 'options', 'stream']);
		expect(req.body.model).toBe('test-model:1b');
		expect(req.body.stream).toBe(false);
		expect(req.body.options).toEqual({ temperature: 0.2 });
		expect(req.body).not.toHaveProperty('format');
		expect(req.body.messages.map((m) => m.role)).toEqual(['system', 'user']);
		expect(req.body.messages[0].content).toBe(SYSTEM_PROMPT);
	});

	it('puts the context, the candidates, the interests and the policy in the user message', async () => {
		await runEditor({ tiers: NO_TIERS });
		const [req] = (await seen()).requests;
		const user = JSON.parse(req.body.messages[1].content);
		expect(Object.keys(user)).toEqual(['context', 'candidates', 'interests', 'policy']);
		expect(user.context).toMatchObject({ language: 'en', date: '2026-03-11', weekday: 'Wednesday', time: '13:00', workday: null, already_shown: [] });
		expect(user.candidates.map((c: { id: string }) => c.id)).toContain('weather:now');
		expect(user.interests).toMatch(/This file tells the editor/);
		expect(user.policy).toMatch(/The bar is high/);
	});

	it('sends the key as a bearer header, and nowhere else', async () => {
		await runEditor({ tiers: NO_TIERS });
		const [req] = (await seen()).requests;
		expect(req.authorization).toBe(`Bearer ${KEY}`);
		expect(JSON.stringify(req.body)).not.toContain(KEY);
	});

	it('sends no Authorization header when there is no key', async () => {
		populate({ editorApiKey: '' });
		await runEditor({ tiers: NO_TIERS });
		expect((await seen()).requests[0].authorization).toBeNull();
	});

	it('sends no entity id, no token, no coordinates, no URL, and Act now lines only as lines not to repeat', async () => {
		const tiers = {
			emergency: [],
			actNow: [{ id: 'radon:6', kind: 'radon', text: 'Radon 6.1 pCi/L' }]
		} as unknown as Tiers;
		putStates(haState('event.test_headlines', '2026-03-11T18:40:00+00:00', { title: 'Story at https://example.test/a about sensor.test_kitchen_temperature' }));
		await runEditor({ tiers: () => tiers });
		const [req] = (await seen()).requests;
		const sent = JSON.stringify(req.body);
		for (const id of trackedIds()) expect(sent, id).not.toContain(id);
		expect(sent).not.toContain('test-token');
		expect(sent).not.toContain(KEY);
		expect(sent).not.toMatch(/https?:/);
		expect(sent).not.toMatch(/\b(sensor|binary_sensor|weather|event|calendar)\.[a-z_]+/);
		expect(sent).not.toMatch(/39\.5|105\.0|latitude|longitude/);
		const user = JSON.parse(req.body.messages[1].content);
		expect(user.context.already_shown).toEqual(['Radon 6.1 pCi/L']);
		expect(JSON.stringify(user.candidates)).not.toContain('Radon');
	});

	it('takes a pick out of a code fence with a sentence before it', async () => {
		await mode('fence');
		const r = await runEditor({ tiers: NO_TIERS });
		expect(r.valid).toBe(true);
		expect(r.pick?.id).toBe('weather:now');
		expect((await seen()).count).toBe(1);
	});

	it('logs a valid answer that picks nothing, with its near miss', async () => {
		await mode('nothing');
		const r = await runEditor({ tiers: NO_TIERS });
		expect(r).toMatchObject({ valid: true, pick: null, why: 'Nothing stands out' });
		expect(r.near).toEqual([{ id: r.candidates[0].id, why: 'Not important enough' }]);
		expect(M.held).toBeNull();
	});

	it('turns an em dash and an en dash in the pick into commas', async () => {
		await mode('dash_text');
		const r = await runEditor({ tiers: NO_TIERS });
		expect(r.pick?.text).toBe('Rain at 3, bring a coat, now');
	});
});

describe('the retry', () => {
	it('asks once more with the validation error when the first answer is invalid, and takes the second', async () => {
		await mode('retry');
		const r = await runEditor({ tiers: NO_TIERS });
		const s = await seen();
		expect(s.count).toBe(2);
		expect(r.valid).toBe(true);
		expect(r.pick?.id).toBe('weather:now');
		const msgs = s.requests[1].body.messages;
		expect(msgs.map((m) => m.role)).toEqual(['system', 'user', 'assistant', 'user']);
		expect(msgs[2].content).toMatch(/forgot the format/);
		expect(msgs[3].content).toMatch(/not valid: The answer holds no JSON object/);
	});

	it('gives up after one retry: logged as invalid, no pick', async () => {
		await mode('always_invalid');
		const r = await runEditor({ tiers: NO_TIERS });
		expect((await seen()).count).toBe(2);
		expect(r).toMatchObject({ valid: false, pick: null, near: [] });
		expect(r.error).toMatch(/^Invalid answer after one retry/);
		expect(M.held).toBeNull();
	});

	it.each([
		['unknown_id', /not the id of a candidate that was sent/],
		['long_text', /70 characters/],
		['url_text', /URL/],
		['repeat_shown', /already shows/]
	])('treats %s as invalid after the retry, and says why', async (m, why) => {
		await mode(m);
		const tiers = { emergency: [], actNow: [{ id: 'radon:6', kind: 'radon', text: 'Radon 6.1 pCi/L' }] } as unknown as Tiers;
		const r = await runEditor({ tiers: () => tiers });
		expect((await seen()).count).toBe(2);
		expect(r.valid).toBe(false);
		expect(r.pick).toBeNull();
		expect(r.error).toMatch(why);
		expect(liveHeldPick()).toBeNull();
	});
});

describe('a call that fails', () => {
	it('logs a 500 as an invalid run, makes no retry, and keeps the last pick', async () => {
		await runEditor({ tiers: NO_TIERS });
		const before = M.held;
		await mode('error500');
		process.env.SIDEBOARD_NOW = '2026-03-11T19:10:00Z';
		putStates(haState('sensor.test_kitchen_temperature', '70', { unit_of_measurement: '\u00b0F' }));
		const r = await runEditor({ tiers: NO_TIERS });
		expect(r).toMatchObject({ valid: false, pick: null, skipped: false });
		expect(r.error).toMatch(/Model answered 500/);
		expect(r.candidates.length).toBeGreaterThan(0);
		expect((await seen()).count).toBe(2);
		expect(M.held).toEqual(before);
	});

	it('times out at the limit and says so', async () => {
		process.env.SIDEBOARD_EDITOR_TIMEOUT_MS = '300';
		await mode('hang');
		const r = await runEditor({ tiers: NO_TIERS });
		expect(r.valid).toBe(false);
		expect(r.error).toMatch(/timed out/);
	});

	it('an unreachable address is an invalid run, not a throw', async () => {
		populate({ editorUrl: 'http://127.0.0.1:9/api/chat' });
		const r = await runEditor({ tiers: NO_TIERS });
		expect(r.valid).toBe(false);
		expect(r.error).toMatch(/Model request failed/);
	});

	it('a 200 with no message.content is invalid', async () => {
		await mode('empty');
		const r = await runEditor({ tiers: NO_TIERS });
		expect(r.valid).toBe(false);
		expect(r.error).toMatch(/no message\.content/);
	});
});

describe('the key never leaks', () => {
	it('scrubs the key from an error body that echoes it, in the run, the log file, the logs and memory', async () => {
		await mode('echo_key');
		const r = await runEditor({ tiers: NO_TIERS });
		expect((await seen()).requests[0].authorization).toBe(`Bearer ${KEY}`);
		expect(r.valid).toBe(false);
		expect(r.error).toMatch(/Model answered 500/);
		expect(r.error).toContain('***');
		expect(JSON.stringify(r)).not.toContain(KEY);
		expect(fs.readFileSync(path.join(dirs, 'data', 'editions.jsonl'), 'utf8')).not.toContain(KEY);
		expect(logs.join('\n')).not.toContain(KEY);
		expect(JSON.stringify(M)).not.toContain(KEY);
	});

	it('never logs the key on a success either', async () => {
		await runEditor({ tiers: NO_TIERS });
		expect(logs.join('\n')).not.toContain(KEY);
		expect(JSON.stringify(M)).not.toContain(KEY);
	});
});

describe('when a run is skipped', () => {
	it('skips, and logs skipped: true, when nothing changed and the pick has not expired', async () => {
		const a = await runEditor({ tiers: NO_TIERS });
		process.env.SIDEBOARD_NOW = '2026-03-11T19:15:00Z';
		const b = await runEditor({ tiers: NO_TIERS });
		expect(a.skipped).toBe(false);
		expect(b).toMatchObject({ skipped: true, skipReason: 'unchanged', valid: true, pick: null });
		expect(b.candidates.length).toBe(a.candidates.length);
		expect((await seen()).count).toBe(1);
		const rows = lines().map((l) => JSON.parse(l));
		expect(rows.map((x) => x.skipped)).toEqual([false, true]);
		expect(M.held?.id).toBe('weather:now');
	});

	it('skips when nothing changed and there is no pick to expire', async () => {
		await mode('nothing');
		await runEditor({ tiers: NO_TIERS });
		const b = await runEditor({ tiers: NO_TIERS });
		expect(b).toMatchObject({ skipped: true, skipReason: 'unchanged' });
		expect((await seen()).count).toBe(1);
	});

	it('runs again when a candidate changed', async () => {
		await runEditor({ tiers: NO_TIERS });
		putStates(haState('sensor.test_kitchen_temperature', '71', { unit_of_measurement: '\u00b0F' }));
		const b = await runEditor({ tiers: NO_TIERS });
		expect(b.skipped).toBe(false);
		expect((await seen()).count).toBe(2);
	});

	it('runs again when interests.md changed, and when policy.md changed', async () => {
		await runEditor({ tiers: NO_TIERS });
		fs.writeFileSync(path.join(dirs, 'config', 'interests.md'), 'We love owls.');
		expect((await runEditor({ tiers: NO_TIERS })).skipped).toBe(false);
		expect((await runEditor({ tiers: NO_TIERS })).skipped).toBe(true);
		fs.writeFileSync(path.join(dirs, 'config', 'policy.md'), 'Never pick anything.');
		expect((await runEditor({ tiers: NO_TIERS })).skipped).toBe(false);
		expect((await seen()).count).toBe(3);
	});

	it('runs again when the screen changed', async () => {
		await runEditor({ tiers: NO_TIERS });
		process.env.SIDEBOARD_NOW = '2026-03-12T02:00:00Z'; // 20:00 local: the evening screen
		const b = await runEditor({ tiers: NO_TIERS });
		expect(b.skipped).toBe(false);
	});

	it('runs again when the last pick has expired, even if nothing changed', async () => {
		const a = await runEditor({ tiers: NO_TIERS });
		expect(a.pick?.minutes).toBe(60);
		process.env.SIDEBOARD_NOW = '2026-03-11T19:59:00Z';
		expect((await runEditor({ tiers: NO_TIERS })).skipped).toBe(true);
		process.env.SIDEBOARD_NOW = '2026-03-11T20:00:01Z';
		expect(liveHeldPick()).toBeNull();
		expect((await runEditor({ tiers: NO_TIERS })).skipped).toBe(false);
		expect((await seen()).count).toBe(2);
	});

	it('does not remember a failed run as done: the next run asks again', async () => {
		await mode('error500');
		await runEditor({ tiers: NO_TIERS });
		await mode('pick');
		const b = await runEditor({ tiers: NO_TIERS });
		expect(b.skipped).toBe(false);
		expect(b.valid).toBe(true);
	});

	it('skips without a call when Home Assistant is offline', async () => {
		S.statesFailures = 3;
		const r = await runEditor({ tiers: NO_TIERS });
		expect(r).toMatchObject({ skipped: true, skipReason: 'ha_offline', candidates: [] });
		expect((await seen()).count).toBe(0);
		expect(lines()).toHaveLength(1);
	});

	it('skips without a call when an emergency is showing', async () => {
		const tiers = { emergency: [{ id: 'leak:x', kind: 'leak', text: 'Leak detected: garage' }], actNow: [] } as unknown as Tiers;
		const r = await runEditor({ tiers: () => tiers });
		expect(r).toMatchObject({ skipped: true, skipReason: 'emergency' });
		expect((await seen()).count).toBe(0);
	});

	it('skips without a call when there is nothing to choose from', async () => {
		populate();
		S.entities = {};
		S.hourly = [];
		S.calToday = [];
		const r = await runEditor({ tiers: NO_TIERS });
		expect(r).toMatchObject({ skipped: true, skipReason: 'no_candidates' });
		expect((await seen()).count).toBe(0);
	});
});

describe('the last valid pick', () => {
	it('is not cleared by a later run that picks nothing: it expires', async () => {
		const a = await runEditor({ tiers: NO_TIERS });
		await mode('nothing');
		putStates(haState('sensor.test_kitchen_temperature', '71', { unit_of_measurement: '\u00b0F' }));
		const b = await runEditor({ tiers: NO_TIERS });
		expect(b.pick).toBeNull();
		expect(M.held).toEqual(a.pick);
		expect(liveHeldPick()).toEqual(a.pick);
	});

	it('is replaced by a newer valid pick', async () => {
		await runEditor({ tiers: NO_TIERS });
		putStates(haState('sensor.test_kitchen_temperature', '71', { unit_of_measurement: '\u00b0F' }));
		await mode('long_text');
		await mode('dash_text');
		const b = await runEditor({ tiers: NO_TIERS });
		expect(M.held).toEqual(b.pick);
		expect(M.held?.text).toBe('Rain at 3, bring a coat, now');
	});

	it('tells the model the line being shown, in live mode only', async () => {
		populate({ editorMode: 'live' });
		await runEditor({ tiers: NO_TIERS });
		putStates(haState('sensor.test_kitchen_temperature', '71', { unit_of_measurement: '\u00b0F' }));
		await runEditor({ tiers: NO_TIERS });
		const user = JSON.parse((await seen()).requests[1].body.messages[1].content);
		expect(user.context.showing_now).toBe('Take an umbrella today');

		await fetch(`${base}/__mock/reset`, { method: 'POST' });
		populate({ editorMode: 'shadow' });
		await runEditor({ tiers: NO_TIERS });
		putStates(haState('sensor.test_kitchen_temperature', '72', { unit_of_measurement: '\u00b0F' }));
		await runEditor({ tiers: NO_TIERS });
		const shadow = JSON.parse((await seen()).requests[1].body.messages[1].content);
		expect(shadow.context.showing_now).toBeNull();
	});
});

describe('the system prompt', () => {
	it('says what the job is, that nothing is the usual answer, and that the answer is JSON only', () => {
		expect(SYSTEM_PROMPT).toMatch(/kitchen wall display/);
		expect(SYSTEM_PROMPT).toMatch(/at a glance/);
		expect(SYSTEM_PROMPT).toMatch(/Picking nothing is the usual and correct answer/);
		expect(SYSTEM_PROMPT).toMatch(/Answer with JSON only/);
		expect(SYSTEM_PROMPT).toMatch(/"pick": null/);
		expect(SYSTEM_PROMPT).toMatch(/at most 60 characters|at most 60/);
	});

	it('is plain English with no em dash and no en dash, and short', () => {
		expect(SYSTEM_PROMPT).not.toMatch(/[\u2013\u2014]/);
		expect(SYSTEM_PROMPT.length).toBeLessThan(2000);
	});
});
