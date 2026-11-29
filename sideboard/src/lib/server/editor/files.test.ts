import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import {
	MAX_LINES,
	MAX_TEXT,
	appendRun,
	capText,
	chooseDir,
	chooseDirs,
	ensureDir,
	readHouseholdFiles,
	recentRuns,
	resetFiles
} from '#lib/server/editor/files.ts';
import { INTERESTS_TEMPLATE, POLICY_TEMPLATE } from '#lib/server/editor/strings.ts';
import type { RunRecord } from '#lib/server/editor/types.ts';

let root: string;
let errors: MockInstance<typeof console.error>;

beforeEach(() => {
	resetFiles();
	root = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'editor-files-'));
	errors = vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
	errors.mockRestore();
	fs.rmSync(root, { recursive: true, force: true });
});

const run = (n: number, over: Partial<RunRecord> = {}): RunRecord => ({
	time: new Date(Date.UTC(2026, 2, 11, 12, 0, 0) + n * 1000).toISOString(),
	mode: 'shadow',
	model: 'test-model',
	skipped: false,
	ms: n,
	candidates: [{ id: 'weather:now', kind: 'weather', text: 'Now.' }],
	pick: null,
	near: [],
	why: `run ${n}`,
	valid: true,
	...over
});

describe('where the folders are', () => {
	it('uses SIDEBOARD_CONFIG_DIR and SIDEBOARD_DATA_DIR when set, resolved from the working directory', () => {
		const d = chooseDirs({ SIDEBOARD_CONFIG_DIR: 'cfg', SIDEBOARD_DATA_DIR: '/abs/data' }, '/work');
		expect(d.config).toEqual({ path: '/work/cfg', source: 'env' });
		expect(d.data).toEqual({ path: '/abs/data', source: 'env' });
	});

	it('ignores a blank variable', () => {
		const d = chooseDir('config', { SIDEBOARD_CONFIG_DIR: '   ' }, root);
		expect(d.source).not.toBe('env');
	});

	it('falls back to .sideboard next to the working directory when /config and /data cannot be used', () => {
		// On a machine with a writable /config or /data (the add-on) the add-on folders win, as they should.
		const d = chooseDirs({}, root);
		if (d.config.source === 'local') expect(d.config.path).toBe(path.join(root, '.sideboard', 'config'));
		if (d.data.source === 'local') expect(d.data.path).toBe(path.join(root, '.sideboard', 'data'));
		else expect(d.data).toEqual({ path: '/data', source: 'addon' });
	});

	it('does not create anything when it only chooses', () => {
		chooseDirs({}, root);
		expect(fs.readdirSync(root)).toEqual([]);
	});
});

describe('the household files', () => {
	it('creates interests.md and policy.md from the templates when they are missing', () => {
		const dir = path.join(root, 'config');
		const out = readHouseholdFiles(dir, 'en');
		expect(fs.existsSync(path.join(dir, 'interests.md'))).toBe(true);
		expect(fs.existsSync(path.join(dir, 'policy.md'))).toBe(true);
		expect(fs.readFileSync(path.join(dir, 'interests.md'), 'utf8')).toBe(INTERESTS_TEMPLATE.en);
		expect(out.interests).toBe(INTERESTS_TEMPLATE.en.trim());
		expect(out.policy).toBe(POLICY_TEMPLATE.en.trim());
	});

	it('writes the templates in the board language', () => {
		const dir = path.join(root, 'config');
		readHouseholdFiles(dir, 'es');
		expect(fs.readFileSync(path.join(dir, 'policy.md'), 'utf8')).toBe(POLICY_TEMPLATE.es);
	});

	it('has templates with an explanation, three or four example lines, and the policy asked for', () => {
		for (const lang of ['en', 'es'] as const) {
			const lines = INTERESTS_TEMPLATE[lang].split('\n').filter((l) => l.startsWith('- '));
			expect(lines.length).toBeGreaterThanOrEqual(3);
			expect(lines.length).toBeLessThanOrEqual(4);
			expect(INTERESTS_TEMPLATE[lang]).toMatch(/2000/);
			expect(POLICY_TEMPLATE[lang]).toMatch(/60/);
		}
		const p = POLICY_TEMPLATE.en;
		expect(p).toMatch(/bar is high/i);
		expect(p).toMatch(/nothing/i);
		expect(p).toMatch(/Never repeat what an alert/);
		expect(p).toMatch(/changes what someone does today/);
		expect(p).toMatch(/at most 60 characters/);
	});

	it('has no em dash and no en dash in either template', () => {
		for (const t of [INTERESTS_TEMPLATE, POLICY_TEMPLATE]) {
			for (const lang of ['en', 'es'] as const) expect(t[lang]).not.toMatch(/[\u2013\u2014]/);
		}
	});

	it('reads the household\u2019s edits on every call, and never overwrites them', () => {
		const dir = path.join(root, 'config');
		readHouseholdFiles(dir, 'en');
		fs.writeFileSync(path.join(dir, 'interests.md'), 'We love owls.');
		expect(readHouseholdFiles(dir, 'en').interests).toBe('We love owls.');
		fs.writeFileSync(path.join(dir, 'interests.md'), 'We love foxes.\n');
		expect(readHouseholdFiles(dir, 'en').interests).toBe('We love foxes.');
		expect(fs.readFileSync(path.join(dir, 'interests.md'), 'utf8')).toBe('We love foxes.\n');
	});

	it('caps each file at 2000 characters, on a whole character', () => {
		const dir = path.join(root, 'config');
		fs.mkdirSync(dir, { recursive: true });
		fs.writeFileSync(path.join(dir, 'interests.md'), 'a'.repeat(5000));
		fs.writeFileSync(path.join(dir, 'policy.md'), '\u{1D54F}'.repeat(3000));
		const out = readHouseholdFiles(dir, 'en');
		expect(MAX_TEXT).toBe(2000);
		expect(Array.from(out.interests)).toHaveLength(2000);
		expect(Array.from(out.policy)).toHaveLength(2000);
		expect(out.policy).not.toMatch(/\uFFFD/);
		expect(capText('  short  ')).toBe('short');
	});
});

describe('a folder that cannot be used', () => {
	function blocked(): string {
		// A folder whose parent is a file cannot be made, as root or not.
		const file = path.join(root, 'a-file');
		fs.writeFileSync(file, 'x');
		return path.join(file, 'sub');
	}

	it('does not throw: empty texts, one log line', () => {
		const dir = blocked();
		expect(() => readHouseholdFiles(dir, 'en')).not.toThrow();
		expect(readHouseholdFiles(dir, 'en')).toEqual({ interests: '', policy: '' });
		expect(readHouseholdFiles(dir, 'en')).toEqual({ interests: '', policy: '' });
		const lines = errors.mock.calls.map((c) => String(c[0])).filter((l) => l.includes('cannot use the folder'));
		expect(lines).toHaveLength(1);
	});

	it('does not throw when logging: the run stays in memory, one log line', () => {
		const dir = blocked();
		expect(appendRun(dir, run(1))).toBe(false);
		expect(appendRun(dir, run(2))).toBe(false);
		expect(recentRuns(dir, 10).map((r) => r.why)).toEqual(['run 2', 'run 1']);
		expect(errors.mock.calls.filter((c) => String(c[0]).includes('cannot use the folder'))).toHaveLength(1);
	});

	it('does not throw for a null folder', () => {
		expect(readHouseholdFiles(null, 'en')).toEqual({ interests: '', policy: '' });
		expect(appendRun(null, run(1))).toBe(false);
		expect(recentRuns(null, 5)).toHaveLength(1);
	});

	it('does not throw for a read only folder', () => {
		const dir = path.join(root, 'ro');
		fs.mkdirSync(dir);
		fs.chmodSync(dir, 0o500);
		try {
			expect(() => readHouseholdFiles(dir, 'en')).not.toThrow();
			expect(() => appendRun(dir, run(1))).not.toThrow();
			if (typeof process.getuid === 'function' && process.getuid() !== 0) expect(ensureDir(dir)).toBe(false);
		} finally {
			fs.chmodSync(dir, 0o700);
		}
	});

	it('reads an unreadable file as empty without throwing', () => {
		const dir = path.join(root, 'config');
		fs.mkdirSync(path.join(dir, 'interests.md'), { recursive: true }); // a folder where the file should be
		expect(() => readHouseholdFiles(dir, 'en')).not.toThrow();
		expect(readHouseholdFiles(dir, 'en').interests).toBe('');
	});
});

describe('editions.jsonl', () => {
	it('gets one JSON line per run, and is read back newest first', () => {
		const dir = path.join(root, 'data');
		for (let i = 1; i <= 3; i++) expect(appendRun(dir, run(i))).toBe(true);
		const lines = fs.readFileSync(path.join(dir, 'editions.jsonl'), 'utf8').trimEnd().split('\n');
		expect(lines).toHaveLength(3);
		expect(JSON.parse(lines[0])).toMatchObject({ mode: 'shadow', model: 'test-model', skipped: false, valid: true });
		expect(recentRuns(dir, 40).map((r) => r.why)).toEqual(['run 3', 'run 2', 'run 1']);
		expect(recentRuns(dir, 2).map((r) => r.why)).toEqual(['run 3', 'run 2']);
	});

	it('keeps every field of a run, including the candidates', () => {
		const dir = path.join(root, 'data');
		const r = run(1, {
			pick: { id: 'weather:now', text: 'Take an umbrella', minutes: 60, kind: 'weather', until: '2026-03-11T13:00:00.000Z' },
			near: [{ id: 'weather:now', why: 'close' }],
			valid: false,
			error: 'Invalid answer'
		});
		appendRun(dir, r);
		expect(recentRuns(dir, 1)[0]).toEqual(r);
	});

	it('rotates at 2000 lines: the newest stay', () => {
		const dir = path.join(root, 'data');
		fs.mkdirSync(dir, { recursive: true });
		const seed = Array.from({ length: MAX_LINES }, (_, i) => JSON.stringify(run(i))).join('\n');
		fs.writeFileSync(path.join(dir, 'editions.jsonl'), `${seed}\n`);
		for (let i = MAX_LINES; i < MAX_LINES + 5; i++) appendRun(dir, run(i));
		const lines = fs.readFileSync(path.join(dir, 'editions.jsonl'), 'utf8').trimEnd().split('\n');
		expect(MAX_LINES).toBe(2000);
		expect(lines).toHaveLength(2000);
		expect(JSON.parse(lines[0]).why).toBe('run 5');
		expect(JSON.parse(lines[lines.length - 1]).why).toBe(`run ${MAX_LINES + 4}`);
		expect(fs.existsSync(path.join(dir, 'editions.jsonl.tmp'))).toBe(false);
	});

	it('counts the lines already in the file when it starts', () => {
		const dir = path.join(root, 'data');
		fs.mkdirSync(dir, { recursive: true });
		const seed = Array.from({ length: MAX_LINES - 1 }, (_, i) => JSON.stringify(run(i))).join('\n');
		fs.writeFileSync(path.join(dir, 'editions.jsonl'), `${seed}\n`);
		appendRun(dir, run(5000));
		expect(fs.readFileSync(path.join(dir, 'editions.jsonl'), 'utf8').trimEnd().split('\n')).toHaveLength(2000);
		appendRun(dir, run(5001));
		const lines = fs.readFileSync(path.join(dir, 'editions.jsonl'), 'utf8').trimEnd().split('\n');
		expect(lines).toHaveLength(2000);
		expect(JSON.parse(lines[lines.length - 1]).why).toBe('run 5001');
	});

	it('skips a half written line when reading', () => {
		const dir = path.join(root, 'data');
		appendRun(dir, run(1));
		fs.appendFileSync(path.join(dir, 'editions.jsonl'), '{"time": "2026-03-11T1');
		fs.appendFileSync(path.join(dir, 'editions.jsonl'), '\n');
		appendRun(dir, run(2));
		expect(recentRuns(dir, 10).map((r) => r.why)).toEqual(['run 2', 'run 1']);
	});
});
