/**
 * The /review page model: plain strings, ready to paint. Pure functions of the status, the runs, the
 * words and the time zone, so a test can feed them synthetic runs.
 */

import type { EditorStatus } from '#lib/server/editor/status.ts';
import type { Candidate, RunRecord } from '#lib/server/editor/types.ts';
import type { Words } from '../../../routes/review/words.ts';

export interface RunView {
	/** `YYYY-MM-DD HH:MM` in the board's time zone. */
	time: string;
	skipped: boolean;
	/** `Skipped: nothing changed...` for a skipped run, else the empty string. */
	skipText: string;
	ms: string;
	/** `Asked the model` or the skip text. */
	headline: string;
	invalid: boolean;
	error: string;
	pick: { text: string; kind: string; length: string } | null;
	/** The words `Picked nothing`, for a valid run that picked nothing. */
	nothing: string;
	near: { text: string; why: string }[];
	why: string;
	candidates: { id: string; kind: string; text: string }[];
}

export interface ReviewModel {
	state: { label: string; value: string }[];
	problem: string | null;
	runs: RunView[];
}

function stamp(iso: string, tz: string): string {
	const d = new Date(iso);
	if (!Number.isFinite(d.getTime())) return iso;
	try {
		const p: Record<string, string> = {};
		for (const { type, value } of new Intl.DateTimeFormat('en-GB', {
			timeZone: tz,
			year: 'numeric',
			month: '2-digit',
			day: '2-digit',
			hour: '2-digit',
			minute: '2-digit',
			hourCycle: 'h23'
		}).formatToParts(d)) {
			p[type] = value;
		}
		return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`;
	} catch {
		return iso;
	}
}

function view(r: RunRecord, w: Words, tz: string): RunView {
	const byId = new Map<string, Candidate>();
	for (const c of Array.isArray(r.candidates) ? r.candidates : []) byId.set(c.id, c);
	const reason = r.skipReason ? (w.reasons[r.skipReason] ?? r.skipReason) : '';
	const valid = r.valid !== false;
	return {
		time: stamp(r.time, tz),
		skipped: r.skipped === true,
		skipText: r.skipped ? `${w.skipped}: ${reason}` : '',
		ms: `${Math.max(0, Math.round(Number(r.ms) || 0))} ${w.ms}`,
		headline: r.skipped ? `${w.skipped}: ${reason}` : w.notSkipped,
		invalid: !r.skipped && !valid,
		error: typeof r.error === 'string' ? r.error : '',
		pick: r.pick
			? {
					text: r.pick.text,
					kind: w.kind[r.pick.kind] ?? r.pick.kind,
					length: `${w.forMinutes} ${r.pick.minutes} ${w.minutes}`
				}
			: null,
		nothing: !r.skipped && valid && !r.pick ? w.pickedNothing : '',
		near: (Array.isArray(r.near) ? r.near : []).map((n) => ({ text: byId.get(n.id)?.text ?? n.id, why: n.why })),
		why: typeof r.why === 'string' ? r.why : '',
		candidates: (Array.isArray(r.candidates) ? r.candidates : []).map((c) => ({
			id: c.id,
			kind: w.kind[c.kind] ?? c.kind,
			text: c.text
		}))
	};
}

/** The whole page model. `last` is the newest run, from memory or the log. */
export function buildReview(status: EditorStatus, runs: readonly RunRecord[], w: Words, tz: string): ReviewModel {
	const last = status.last ?? runs[0] ?? null;
	const lastText = last
		? `${stamp(last.time, tz)}: ${
				last.skipped
					? `${w.skipped}, ${w.reasons[last.skipReason ?? ''] ?? last.skipReason ?? ''}`
					: last.valid
						? last.pick
							? `${w.picked}: ${last.pick.text}`
							: w.pickedNothing
						: w.invalid
			}`
		: w.never;
	const state = [
		{ label: w.mode, value: w.modes[status.mode] ?? status.mode },
		{ label: w.model, value: status.model || w.notSet },
		{ label: w.endpoint, value: status.host },
		{ label: w.interval, value: `${status.minutes} ${w.minutes}` },
		{ label: w.timer, value: status.running ? w.timerOn : w.timerOff },
		{ label: w.lastRun, value: lastText },
		{ label: w.key, value: status.keySet ? w.yes : w.no },
		{ label: w.configFolder, value: status.configDir },
		{ label: w.dataFolder, value: status.dataDir }
	];
	const problem =
		status.problem === 'no_model' ? w.problemNoModel : status.problem === 'bad_key' ? w.problemBadKey : null;
	return { state, problem, runs: runs.map((r) => view(r, w, tz)) };
}
