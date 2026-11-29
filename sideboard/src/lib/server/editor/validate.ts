/**
 * Reading and checking the model's answer. Ollama's cloud does not enforce a JSON schema, so
 * nothing here trusts the model: the first JSON object is cut out of whatever text came back,
 * and every rule of the answer is checked in code. A model never decides anything outside this file's rules.
 */

import type { Answer, Candidate, HeldPick, Near } from '#lib/server/editor/types.ts';

export const MAX_TEXT_CHARS = 60;
export const MAX_NEAR_WHY = 80;
export const MAX_WHY = 120;
export const MAX_NEAR = 3;
export const MIN_MINUTES = 15;
export const MAX_MINUTES = 240;

/**
 * The first JSON object in a text: models wrap the answer in a code fence or add a sentence.
 * Returns the parsed object, or null when there is none. A `<think>` block is skipped.
 */
export function extractJson(content: string): Record<string, unknown> | null {
	const text = content.replace(/<think>[\s\S]*?<\/think>/gi, '');
	for (let start = text.indexOf('{'); start !== -1; start = text.indexOf('{', start + 1)) {
		const end = matchingBrace(text, start);
		if (end === -1) continue;
		try {
			const value: unknown = JSON.parse(text.slice(start, end + 1));
			if (value && typeof value === 'object' && !Array.isArray(value)) {
				return value as Record<string, unknown>;
			}
		} catch {
			// not JSON: try the next opening brace
		}
	}
	return null;
}

/** The index of the brace that closes the one at `start`, skipping strings, or -1. */
function matchingBrace(text: string, start: number): number {
	let depth = 0;
	let inString = false;
	for (let i = start; i < text.length; i++) {
		const c = text[i];
		if (inString) {
			if (c === '\\') i++;
			else if (c === '"') inString = false;
			continue;
		}
		if (c === '"') inString = true;
		else if (c === '{') depth++;
		else if (c === '}' && --depth === 0) return i;
	}
	return -1;
}

// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/;
const URL_LIKE = /(https?:\/\/|www\.|\b[\w-]+\.(com|net|org|io|gov|edu|app|dev|ai|co|us|uk|info|me|tv)\b)/i;
const DASHES = /\s*[\u2013\u2014]\s*/g;
const EMOJI = /\p{Extended_Pictographic}/u;

/** Em and en dashes become a comma and a space: soccer, dash, 5 PM becomes `Soccer, 5 PM`. */
export function replaceDashes(s: string): string {
	return s.replace(DASHES, ', ');
}

const same = (a: string, b: string): boolean =>
	a.trim().replace(/\s+/g, ' ').toLowerCase() === b.trim().replace(/\s+/g, ' ').toLowerCase();

const length = (s: string): number => Array.from(s).length;

export type Checked = { ok: true; answer: Answer } | { ok: false; error: string };

const fail = (error: string): Checked => ({ ok: false, error });

/**
 * Check a parsed answer. `sent` are the candidate ids that were sent, `shown` the Emergency and Act now
 * lines on the board. The rules, all of them:
 *  - `pick` is present and is null or an object; `pick.id` and every `near[].id` were sent
 *  - `pick.text` is 1 to 60 characters after trimming, one line, no control character, no URL, no emoji,
 *    em and en dashes become commas, and it is not (ignoring case) a line the board already shows
 *  - `pick.minutes` is a number, clamped to 15 to 240
 *  - `near` is a list of up to 3 of `{ id, why }`, `why` up to 80 characters; `why` is a string up to 120
 *  - unknown keys are ignored; anything else is invalid
 */
export function validateAnswer(raw: unknown, sent: ReadonlySet<string>, shown: readonly string[]): Checked {
	if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return fail('The answer is not a JSON object.');
	const a = raw as Record<string, unknown>;

	if (!('pick' in a)) return fail('"pick" is missing: use null or an object.');
	let pick: Answer['pick'] = null;
	if (a.pick !== null) {
		if (typeof a.pick !== 'object' || Array.isArray(a.pick)) return fail('"pick" must be null or an object.');
		const p = a.pick as Record<string, unknown>;
		if (typeof p.id !== 'string' || !sent.has(p.id)) {
			return fail('"pick.id" is not the id of a candidate that was sent.');
		}
		if (typeof p.text !== 'string') return fail('"pick.text" must be a string.');
		const trimmed = p.text.trim();
		if (CONTROL.test(trimmed)) return fail('"pick.text" must be one line with no control characters.');
		if (EMOJI.test(trimmed)) return fail('"pick.text" must not contain an emoji.');
		if (URL_LIKE.test(trimmed)) return fail('"pick.text" must not contain a URL.');
		const text = replaceDashes(trimmed).trim();
		const n = length(text);
		if (n < 1) return fail('"pick.text" is empty.');
		if (n > MAX_TEXT_CHARS) return fail(`"pick.text" is ${n} characters: at most ${MAX_TEXT_CHARS}.`);
		if (shown.some((line) => same(line, text))) {
			return fail('"pick.text" repeats a line the board already shows.');
		}
		if (typeof p.minutes !== 'number' || !Number.isFinite(p.minutes)) {
			return fail('"pick.minutes" must be a number from 15 to 240.');
		}
		const minutes = Math.round(Math.min(MAX_MINUTES, Math.max(MIN_MINUTES, p.minutes)));
		pick = { id: p.id, text, minutes };
	}

	let near: Near[] = [];
	if (a.near !== undefined) {
		if (!Array.isArray(a.near)) return fail('"near" must be a list.');
		if (a.near.length > MAX_NEAR) return fail(`"near" has ${a.near.length} entries: at most ${MAX_NEAR}.`);
		for (const item of a.near as unknown[]) {
			if (!item || typeof item !== 'object' || Array.isArray(item)) return fail('Each "near" entry must be an object.');
			const n = item as Record<string, unknown>;
			if (typeof n.id !== 'string' || !sent.has(n.id)) {
				return fail('A "near" id is not the id of a candidate that was sent.');
			}
			if (typeof n.why !== 'string') return fail('Each "near" entry needs a "why" string.');
			const why = n.why.trim();
			if (length(why) > MAX_NEAR_WHY) return fail(`A "near" why is longer than ${MAX_NEAR_WHY} characters.`);
			near.push({ id: n.id, why });
		}
	}
	near = near.map((n) => ({ id: n.id, why: replaceDashes(n.why) }));

	let why = '';
	if (a.why !== undefined) {
		if (typeof a.why !== 'string') return fail('"why" must be a string.');
		why = a.why.trim();
		if (length(why) > MAX_WHY) return fail(`"why" is longer than ${MAX_WHY} characters.`);
		why = replaceDashes(why);
	}
	return { ok: true, answer: { pick, near, why } };
}

/** The pick with its candidate's kind and the time it stops being worth showing. */
export function holdPick(pick: NonNullable<Answer['pick']>, candidates: readonly Candidate[], from: Date): HeldPick | null {
	const c = candidates.find((x) => x.id === pick.id);
	if (!c) return null;
	return {
		...pick,
		kind: c.kind,
		until: new Date(from.getTime() + pick.minutes * 60_000).toISOString()
	};
}
