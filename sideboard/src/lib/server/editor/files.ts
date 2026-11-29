/**
 * The household's files and the editor's own log.
 *
 *  - Config folder, edited by people: `interests.md` and `policy.md`. Made from a template when missing.
 *  - Data folder, written by the add-on only: `editions.jsonl`, one line per run, rotated at 2000 lines.
 *
 * Where the folders are: `SIDEBOARD_CONFIG_DIR` and `SIDEBOARD_DATA_DIR` when set, else `/config` and
 * `/data` when they exist and can be written (the add-on), else a `.sideboard/` folder in the working
 * directory (a laptop). A folder that cannot be used is logged once and the editor runs without it:
 * nothing here ever throws.
 */

import fs from 'node:fs';
import path from 'node:path';
import { INTERESTS_TEMPLATE, POLICY_TEMPLATE, type EditorLang } from '#lib/server/editor/strings.ts';
import type { RunRecord } from '#lib/server/editor/types.ts';

/** Lines kept in `editions.jsonl`. */
export const MAX_LINES = 2000;
/** Characters of each household file that are sent. */
export const MAX_TEXT = 2000;
/** Runs kept in memory for /review when the log cannot be read. */
const MEMORY_RUNS = 40;

export interface Dirs {
	/** Holds `interests.md` and `policy.md`. Null when it cannot be used. */
	config: string | null;
	/** Holds `editions.jsonl`. Null when it cannot be used. */
	data: string | null;
}

export interface DirChoice {
	path: string;
	source: 'env' | 'addon' | 'local';
}

function usable(dir: string): boolean {
	try {
		if (!fs.statSync(dir).isDirectory()) return false;
		fs.accessSync(dir, fs.constants.R_OK | fs.constants.W_OK);
		return true;
	} catch {
		return false;
	}
}

/** Choose a folder by the rules above. Does not create anything. */
export function chooseDir(
	kind: 'config' | 'data',
	env: Record<string, string | undefined> = process.env,
	cwd: string = process.cwd()
): DirChoice {
	const named = env[kind === 'config' ? 'SIDEBOARD_CONFIG_DIR' : 'SIDEBOARD_DATA_DIR'];
	if (named && named.trim() !== '') return { path: path.resolve(cwd, named.trim()), source: 'env' };
	const addon = `/${kind}`;
	if (usable(addon)) return { path: addon, source: 'addon' };
	return { path: path.join(cwd, '.sideboard', kind), source: 'local' };
}

/** The two folders in use. Their names only: nothing is created yet. */
export function chooseDirs(
	env: Record<string, string | undefined> = process.env,
	cwd: string = process.cwd()
): { config: DirChoice; data: DirChoice } {
	return { config: chooseDir('config', env, cwd), data: chooseDir('data', env, cwd) };
}

const warned = new Set<string>();

function warnOnce(key: string, msg: string): void {
	if (warned.has(key)) return;
	warned.add(key);
	console.error(msg);
}

/** Forget what was logged and counted (tests). */
export function resetFiles(): void {
	warned.clear();
	counts.clear();
	memory.length = 0;
}

/** Make a folder and check it can be written. False, with one log line, when it cannot. */
export function ensureDir(dir: string): boolean {
	try {
		fs.mkdirSync(dir, { recursive: true });
		fs.accessSync(dir, fs.constants.R_OK | fs.constants.W_OK);
		return true;
	} catch (err) {
		warnOnce(`dir:${dir}`, `editor: cannot use the folder ${dir} (${(err as Error).message}). Running without it.`);
		return false;
	}
}

/** The first `MAX_TEXT` characters of a text, cut on a whole character. */
export function capText(text: string): string {
	const chars = Array.from(text.trim());
	return chars.length > MAX_TEXT ? chars.slice(0, MAX_TEXT).join('') : chars.join('');
}

function readOrMake(dir: string, name: string, template: string): string {
	const file = path.join(dir, name);
	try {
		if (!fs.existsSync(file)) fs.writeFileSync(file, template, { flag: 'wx' });
	} catch (err) {
		// Another process made it first, or the folder is read only: fall through to reading.
		if ((err as NodeJS.ErrnoException).code !== 'EEXIST') {
			warnOnce(`make:${file}`, `editor: cannot create ${file} (${(err as Error).message}).`);
		}
	}
	try {
		return capText(fs.readFileSync(file, 'utf8'));
	} catch (err) {
		warnOnce(`read:${file}`, `editor: cannot read ${file} (${(err as Error).message}).`);
		return '';
	}
}

export interface HouseholdText {
	interests: string;
	policy: string;
}

/**
 * Both household files, each capped. Creates the folder and a starter file for each missing one.
 * A folder that cannot be used gives empty texts.
 */
export function readHouseholdFiles(dir: string | null, lang: EditorLang): HouseholdText {
	if (!dir || !ensureDir(dir)) return { interests: '', policy: '' };
	return {
		interests: readOrMake(dir, 'interests.md', INTERESTS_TEMPLATE[lang]),
		policy: readOrMake(dir, 'policy.md', POLICY_TEMPLATE[lang])
	};
}

// ------------------------------------------------------------------------------------ the log

const LOG = 'editions.jsonl';
/** Lines in each log file, counted once and then kept. */
const counts = new Map<string, number>();
const memory: RunRecord[] = [];

function countLines(file: string): number {
	try {
		return fs.readFileSync(file, 'utf8').split('\n').filter((l) => l !== '').length;
	} catch {
		return 0;
	}
}

/**
 * Add one run to the log and to the short memory. Rotates at `MAX_LINES`: the newest lines stay.
 * Returns false (after one log line) when the file cannot be written; the run is still in memory.
 */
export function appendRun(dir: string | null, run: RunRecord): boolean {
	memory.unshift(run);
	if (memory.length > MEMORY_RUNS) memory.length = MEMORY_RUNS;
	if (!dir || !ensureDir(dir)) return false;
	const file = path.join(dir, LOG);
	try {
		fs.appendFileSync(file, `${JSON.stringify(run)}\n`);
		const n = (counts.get(file) ?? countLines(file) - 1) + 1;
		counts.set(file, n);
		if (n > MAX_LINES) {
			const lines = fs.readFileSync(file, 'utf8').split('\n').filter((l) => l !== '');
			const keep = lines.slice(-MAX_LINES);
			const tmp = `${file}.tmp`;
			fs.writeFileSync(tmp, `${keep.join('\n')}\n`);
			fs.renameSync(tmp, file);
			counts.set(file, keep.length);
		}
		return true;
	} catch (err) {
		warnOnce(`write:${file}`, `editor: cannot write ${file} (${(err as Error).message}).`);
		return false;
	}
}

/** The newest `n` runs, newest first: from the log when it can be read, else from memory. */
export function recentRuns(dir: string | null, n: number): RunRecord[] {
	if (dir) {
		try {
			const lines = fs.readFileSync(path.join(dir, LOG), 'utf8').split('\n').filter((l) => l !== '');
			const out: RunRecord[] = [];
			for (let i = lines.length - 1; i >= 0 && out.length < n; i--) {
				try {
					const r = JSON.parse(lines[i]) as RunRecord;
					if (r && typeof r === 'object' && typeof r.time === 'string') out.push(r);
				} catch {
					// a half written line is skipped
				}
			}
			if (out.length > 0) return out;
		} catch {
			// no log yet, or unreadable: use the memory
		}
	}
	return memory.slice(0, n);
}
