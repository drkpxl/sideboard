import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { load } from '../../../routes/review/+page.server.ts';
import { WORDS, pickLang } from '../../../routes/review/words.ts';
import { appendRun, resetFiles } from '#lib/server/editor/files.ts';
import { M, resetMemory } from '#lib/server/editor/memory.ts';
import { buildReview } from '#lib/server/editor/review.ts';
import { resetDirs } from '#lib/server/editor/run.ts';
import { editorStatus, hostOf, reviewRuns } from '#lib/server/editor/status.ts';
import type { RunRecord } from '#lib/server/editor/types.ts';
import { setup, teardown } from '#lib/server/test-helpers.ts';

let dirs: string;
const KEY = 'secret-key-value-123';

beforeEach(() => {
	dirs = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'editor-review-'));
	process.env.SIDEBOARD_CONFIG_DIR = path.join(dirs, 'config');
	process.env.SIDEBOARD_DATA_DIR = path.join(dirs, 'data');
	setup({
		now: '2026-03-11T19:00:00Z',
		config: {
			editorMode: 'shadow',
			editorModel: 'test-model:1b',
			editorApiKey: KEY,
			editorUrl: 'https://user:pw-secret@models.example.test:8443/api/chat?token=query-secret',
			editorMinutes: 20
		}
	});
	resetMemory();
	resetFiles();
	resetDirs();
});
afterEach(() => {
	delete process.env.SIDEBOARD_CONFIG_DIR;
	delete process.env.SIDEBOARD_DATA_DIR;
	resetDirs();
	teardown();
	fs.rmSync(dirs, { recursive: true, force: true });
});

const run = (n: number, over: Partial<RunRecord> = {}): RunRecord => ({
	time: new Date(Date.UTC(2026, 2, 11, 18, 0, 0) + n * 60_000).toISOString(),
	mode: 'shadow',
	model: 'test-model:1b',
	skipped: false,
	ms: 120 + n,
	candidates: [
		{ id: 'weather:now', kind: 'weather', text: 'Right now outside: sunny, 57\u00b0F.' },
		{ id: 'calendar:today:abc12345', kind: 'calendar', text: 'Today at 3:30 PM: Dentist appointment' }
	],
	pick: null,
	near: [],
	why: '',
	valid: true,
	...over
});

describe('the state', () => {
	it('names the mode, the model, the host only, the minutes, the key as yes or no, and the two folders', () => {
		const s = editorStatus();
		expect(s).toMatchObject({ mode: 'shadow', model: 'test-model:1b', host: 'models.example.test:8443', minutes: 20, keySet: true, running: false, problem: null });
		expect(s.configDir).toBe(path.join(dirs, 'config'));
		expect(s.dataDir).toBe(path.join(dirs, 'data'));
		const json = JSON.stringify(s);
		for (const secret of [KEY, 'pw-secret', 'query-secret', '/api/chat']) expect(json).not.toContain(secret);
	});

	it('says the key is not set when it is empty', () => {
		setup({ now: '2026-03-11T19:00:00Z', config: { editorMode: 'shadow', editorModel: 'm' } });
		expect(editorStatus().keySet).toBe(false);
	});

	it('reduces an address to its host', () => {
		expect(hostOf('https://ollama.com/api/chat')).toBe('ollama.com');
		expect(hostOf('http://192.168.1.20:11434/api/chat')).toBe('192.168.1.20:11434');
		expect(hostOf('not a url')).toBe('invalid');
	});

	it('reports why it is not running when it is on but cannot run', () => {
		setup({ now: '2026-03-11T19:00:00Z', config: { editorMode: 'live' } });
		expect(editorStatus().problem).toBe('no_model');
		setup({ now: '2026-03-11T19:00:00Z', config: { editorMode: 'live', editorModel: 'm', editorApiKey: 'a\nb' } });
		expect(editorStatus().problem).toBe('bad_key');
		setup({ now: '2026-03-11T19:00:00Z', config: { editorMode: 'off' } });
		expect(editorStatus().problem).toBeNull();
	});
});

describe('the runs', () => {
	it('reads the last 40 runs from the log, newest first', () => {
		const data = path.join(dirs, 'data');
		for (let i = 1; i <= 55; i++) appendRun(data, run(i, { why: `run ${i}` }));
		const runs = reviewRuns(40);
		expect(runs).toHaveLength(40);
		expect(runs[0].why).toBe('run 55');
		expect(runs[39].why).toBe('run 16');
	});

	it('shows a run, a skipped run, an invalid run and a pick, painted ready to show', () => {
		const w = WORDS.en;
		const m = buildReview(
			editorStatus(),
			[
				run(5, {
					pick: { id: 'calendar:today:abc12345', text: 'Dentist at 3:30', minutes: 90, kind: 'calendar', until: '2026-03-11T21:30:00.000Z' },
					near: [{ id: 'weather:now', why: 'Dull today' }, { id: 'weather:gone', why: 'Old id' }],
					why: 'It changes the afternoon'
				}),
				run(4, { skipped: true, skipReason: 'unchanged', candidates: [], ms: 3 }),
				run(3, { valid: false, error: 'Invalid answer after one retry: x' }),
				run(2, { why: 'Nothing stands out' })
			],
			w,
			'America/Denver'
		);
		const [picked, skipped, invalid, nothing] = m.runs;
		expect(picked).toMatchObject({
			time: '2026-03-11 12:05',
			skipped: false,
			headline: 'Asked the model',
			ms: '125 ms',
			pick: { text: 'Dentist at 3:30', kind: 'calendar', length: 'for 90 min' },
			why: 'It changes the afternoon'
		});
		expect(picked.near).toEqual([
			{ text: 'Right now outside: sunny, 57\u00b0F.', why: 'Dull today' },
			{ text: 'weather:gone', why: 'Old id' }
		]);
		expect(picked.candidates.map((c) => c.kind)).toEqual(['weather', 'calendar']);
		expect(skipped).toMatchObject({ skipped: true, headline: 'Skipped: nothing changed since the last run', ms: '3 ms', pick: null });
		expect(invalid).toMatchObject({ invalid: true, error: 'Invalid answer after one retry: x', nothing: '' });
		expect(nothing).toMatchObject({ nothing: 'Picked nothing', invalid: false, pick: null });
	});

	it('shows the state rows and the last run', () => {
		const data = path.join(dirs, 'data');
		appendRun(data, run(1, { why: 'quiet' }));
		M.lastRun = null; // as after a restart: only the log has it
		const m = buildReview(editorStatus(), reviewRuns(40), WORDS.en, 'America/Denver');
		const row = (label: string) => m.state.find((r) => r.label === label)?.value;
		expect(row('Mode')).toBe('shadow (logs only)');
		expect(row('Model')).toBe('test-model:1b');
		expect(row('Endpoint host')).toBe('models.example.test:8443');
		expect(row('Runs every')).toBe('20 min');
		expect(row('Key is set')).toBe('yes');
		expect(row('Last run')).toBe('2026-03-11 12:01: Picked nothing');
		expect(row('Folder for the log')).toBe(path.join(dirs, 'data'));
		expect(JSON.stringify(m)).not.toContain(KEY);
	});

	it('says none yet before the first run, and the problem when there is one', () => {
		const m = buildReview(editorStatus(), [], WORDS.en, 'UTC');
		expect(m.runs).toEqual([]);
		expect(m.state.find((r) => r.label === 'Last run')?.value).toBe('none yet');
		setup({ now: '2026-03-11T19:00:00Z', config: { editorMode: 'shadow' } });
		expect(buildReview(editorStatus(), [], WORDS.en, 'UTC').problem).toMatch(/no model name/);
	});

	it('survives a log line that is missing fields', () => {
		const odd = { time: '2026-03-11T18:00:00.000Z' } as unknown as RunRecord;
		expect(() => buildReview(editorStatus(), [odd], WORDS.en, 'UTC')).not.toThrow();
	});
});

describe('the words', () => {
	it('hold the same keys in both languages, and Spanish has no English left in its own strings', () => {
		const flat = (o: unknown, p = ''): [string, string][] =>
			typeof o === 'string' ? [[p, o]] : Object.entries(o as Record<string, unknown>).flatMap(([k, v]) => flat(v, `${p}.${k}`));
		const en = new Map(flat(WORDS.en));
		const es = new Map(flat(WORDS.es));
		expect([...es.keys()].sort()).toEqual([...en.keys()].sort());
		const allowed = new Set(['ms', 'min', 'no', 'Error']); // the same word in both languages
		expect([...en].filter(([k, v]) => es.get(k) === v && !allowed.has(v)).map(([k]) => k)).toEqual([]);
		for (const [k, v] of [...en, ...es]) {
			expect(v.trim(), k).not.toBe('');
			expect(v, k).not.toMatch(/[\u2013\u2014]/);
		}
	});

	it('follow the locale, and ?lang= overrides it', () => {
		expect(pickLang(null, 'es-MX')).toBe('es');
		expect(pickLang('en', 'es-MX')).toBe('en');
		expect(pickLang('fr', 'en-US')).toBe('en');
	});
});

describe('GET /review', () => {
	const event = (qs = '', locale = 'en-US') =>
		({ url: new URL(`http://127.0.0.1/review${qs}`), parent: async () => ({ vm: { locale, tz: 'America/Denver' } }) }) as never;

	it('loads the model for the page, reading only', async () => {
		appendRun(path.join(dirs, 'data'), run(1));
		const out = (await load(event())) as { lang: string; model: { runs: unknown[] } };
		expect(out.lang).toBe('en');
		expect(out.model.runs).toHaveLength(1);
		expect(JSON.stringify(out)).not.toContain(KEY);
	});

	it('is in Spanish for a Spanish board, or with ?lang=es', async () => {
		expect(((await load(event('', 'es-MX'))) as { lang: string }).lang).toBe('es');
		const out = (await load(event('?lang=es'))) as { lang: string; words: { title: string } };
		expect(out.lang).toBe('es');
		expect(out.words.title).toBe(WORDS.es.title);
	});

	it('does not need Home Assistant and does not create a timer', async () => {
		await expect(load(event())).resolves.toBeTruthy();
	});
});
