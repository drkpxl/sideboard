/**
 * One run of the editor: gather the candidates, ask the model, check the answer in code, log the run.
 * The model never decides anything outside `validate.ts`: Emergency and Act now lines come from
 * the tiers and are only ever sent as lines not to repeat.
 */

import { now } from '#lib/server/clock.ts';
import { editorSettings } from '#lib/server/config.ts';
import { buildCandidates, buildContext, inputHash } from '#lib/server/editor/candidates.ts';
import { appendRun, chooseDirs, readHouseholdFiles } from '#lib/server/editor/files.ts';
import { M, liveHeldPick } from '#lib/server/editor/memory.ts';
import { chat, TIMEOUT_MS } from '#lib/server/editor/model.ts';
import { buildMessages, retryMessages, type ChatMessage } from '#lib/server/editor/prompt.ts';
import { errorText } from '#lib/server/editor/scrub.ts';
import { editorLang } from '#lib/server/editor/strings.ts';
import type { Answer, Candidate, HeldPick, RunRecord } from '#lib/server/editor/types.ts';
import { extractJson, holdPick, validateAnswer } from '#lib/server/editor/validate.ts';
import { getHaLink } from '#lib/server/state.ts';
import { buildTiers, screen } from '#lib/server/viewmodel.ts';
import type { Tiers } from '#lib/types.ts';

/** A positive whole number from the environment (tests only), else `fallback`. */
function envMs(name: string, fallback: number): number {
	const n = Number(process.env[name]);
	return Number.isInteger(n) && n > 0 ? n : fallback;
}

/** Seconds to wait after the first good states poll. 60 s; `SIDEBOARD_EDITOR_FIRST_MS` is for tests only. */
export const firstDelayMs = (): number => envMs('SIDEBOARD_EDITOR_FIRST_MS', 60_000);
/** Time between runs. `editor_minutes`; `SIDEBOARD_EDITOR_INTERVAL_MS` is for tests only. */
export const intervalMs = (minutes: number): number => envMs('SIDEBOARD_EDITOR_INTERVAL_MS', minutes * 60_000);
/** The model call's time limit. 45 s; `SIDEBOARD_EDITOR_TIMEOUT_MS` is for tests only. */
export const timeoutMs = (): number => envMs('SIDEBOARD_EDITOR_TIMEOUT_MS', TIMEOUT_MS);

/** The folders in use, chosen once per process. */
let dirs: ReturnType<typeof chooseDirs> | null = null;
export function editorDirs(): ReturnType<typeof chooseDirs> {
	return (dirs ??= chooseDirs());
}
/** Forget the folders chosen (tests). */
export function resetDirs(): void {
	dirs = null;
}

export interface RunDeps {
	/** The model call. Default: the real one. */
	chat?: typeof chat;
	/** The tiers. Default: the board's. */
	tiers?: () => Tiers;
}

type Outcome = { ok: true; answer: Answer } | { ok: false; error: string };

/** Ask, check, and on an invalid answer ask once more with the error added. */
async function ask(
	messages: ChatMessage[],
	sent: ReadonlySet<string>,
	shown: readonly string[],
	call: typeof chat
): Promise<Outcome> {
	const e = editorSettings();
	const settings = { url: e.url, key: e.key, model: e.model, timeoutMs: timeoutMs() };
	let convo = messages;
	let last = 'The answer was not valid.';
	for (let attempt = 0; attempt < 2; attempt++) {
		const content = await call(settings, convo);
		const json = extractJson(content);
		const checked = json ? validateAnswer(json, sent, shown) : null;
		if (checked?.ok) return { ok: true, answer: checked.answer };
		last = checked ? checked.error : 'The answer holds no JSON object.';
		convo = retryMessages(messages, content, last);
	}
	return { ok: false, error: `Invalid answer after one retry: ${last}` };
}

function record(r: Omit<RunRecord, 'time' | 'mode' | 'model'>): RunRecord {
	const e = editorSettings();
	return { time: now().toISOString(), mode: e.mode, model: e.model, ...r };
}

function finish(run: RunRecord): RunRecord {
	M.lastRun = run;
	appendRun(editorDirs().data.path, run);
	return run;
}

/** One run. Never throws: a failure is logged in the run's own line. */
export async function runEditor(deps: RunDeps = {}): Promise<RunRecord> {
	const E = editorSettings();
	const started = performance.now();
	const ms = (): number => Math.round(performance.now() - started);
	const call = deps.chat ?? chat;
	/** What was gathered, so a failed call still logs the candidates it was given. */
	let gathered: Candidate[] = [];
	try {
		const tiers = (deps.tiers ?? buildTiers)();
		const skip = (reason: string, candidates: Candidate[] = []): RunRecord =>
			finish(
				record({ skipped: true, skipReason: reason, ms: ms(), candidates, pick: null, near: [], why: '', valid: true })
			);
		if (getHaLink().offline) return skip('ha_offline');
		if (tiers.emergency.length > 0) return skip('emergency');

		const lang = editorLang();
		const files = readHouseholdFiles(editorDirs().config.path, lang);
		const candidates = buildCandidates(tiers);
		gathered = candidates;
		const screenName = screen();
		const hash = inputHash(candidates, screenName, files.interests, files.policy);
		const held = liveHeldPick();
		if (candidates.length === 0) return skip('no_candidates');
		if (hash === M.lastHash && (M.held === null || held !== null)) return skip('unchanged', candidates);

		const shown = [...tiers.emergency, ...tiers.actNow].map((i) => i.text);
		const context = buildContext(screenName, tiers, E.mode === 'live' && held ? held.text : null);
		const messages = buildMessages(context, candidates, files.interests, files.policy);
		const out = await ask(messages, new Set(candidates.map((c) => c.id)), shown, call);

		if (!out.ok) {
			const error = errorText(out.error, E.key);
			console.error(`editor: ${error}`);
			return finish(record({ skipped: false, ms: ms(), candidates, pick: null, near: [], why: '', valid: false, error }));
		}
		let pick: HeldPick | null = null;
		if (out.answer.pick) {
			pick = holdPick(out.answer.pick, candidates, now());
			if (pick) M.held = pick;
		}
		M.lastHash = hash;
		console.log(
			pick
				? `editor: picked ${pick.id} for ${pick.minutes} min in ${ms()} ms`
				: `editor: picked nothing in ${ms()} ms`
		);
		return finish(
			record({ skipped: false, ms: ms(), candidates, pick, near: out.answer.near, why: out.answer.why, valid: true })
		);
	} catch (err) {
		const error = errorText(err, E.key);
		console.error(`editor: run failed: ${error}`);
		return finish(
			record({ skipped: false, ms: ms(), candidates: gathered, pick: null, near: [], why: '', valid: false, error })
		);
	}
}
