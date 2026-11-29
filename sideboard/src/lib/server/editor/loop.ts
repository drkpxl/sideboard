/**
 * The editor's timer, started with the pollers and stopped with them. It copies the pollers' guards:
 * a run that outlasts its interval is never joined by a second one, the timers never keep the process
 * alive, and `stopEditor` clears them all.
 *
 * Timing: the first run is 60 seconds after the first good states poll, then one run every
 * `editor_minutes`. No timer is faster than a minute, except where a test sets the two environment
 * variables (`SIDEBOARD_EDITOR_FIRST_MS`, `SIDEBOARD_EDITOR_INTERVAL_MS`).
 * `editor_mode` off, no model name, or a key that cannot be sent: no timer at all.
 */

import { editorSettings, getConfig } from '#lib/server/config.ts';
import { M } from '#lib/server/editor/memory.ts';
import { firstDelayMs, intervalMs, runEditor } from '#lib/server/editor/run.ts';
import { BAD_KEY } from '#lib/server/editor/scrub.ts';
import { broadcast } from '#lib/server/sse.ts';
import type { Config } from '#lib/types.ts';

type Handle = ReturnType<typeof setTimeout>;

interface Loop {
	armed: boolean;
	firstScheduled: boolean;
	inFlight: boolean;
	first: Handle | null;
	every: Handle | null;
	/** The run to make. Replaced in tests. */
	run: () => Promise<unknown>;
}

const loop: Loop = { armed: false, firstScheduled: false, inFlight: false, first: null, every: null, run: runEditor };

/** Why the editor cannot run with this config, as a code, or null when it can. Mode `off` is not a reason: it is silence. */
export function offCode(c: Config): 'no_model' | 'bad_key' | null {
	const e = editorSettings(c);
	if (e.mode === 'off') return null;
	if (e.model === '') return 'no_model';
	if (e.key !== '' && BAD_KEY.test(e.key)) return 'bad_key';
	return null;
}

/** The same as a log line. It never holds the key: that is a secret. */
export function offReason(c: Config): string | null {
	const code = offCode(c);
	if (code === 'no_model') return 'editor_model is empty, so the editor stays off. Set one model name to turn it on.';
	if (code === 'bad_key') {
		return 'The editor key holds a control or non-ASCII character (a wrapped paste?), so the editor stays off.';
	}
	return null;
}

/** True when the config asks for a run and nothing stops it. */
export function editorEnabled(c: Config = getConfig()): boolean {
	return editorSettings(c).mode !== 'off' && offReason(c) === null;
}

/** Arm the timer. It does nothing until the first good states poll (`editorStatesOk`). Logs one line when it will not run. */
export function startEditor(run: () => Promise<unknown> = runEditor): boolean {
	stopEditor();
	loop.run = run;
	const c = getConfig();
	const why = offReason(c);
	M.offReason = why;
	if (editorSettings(c).mode === 'off' || why !== null) {
		if (why !== null) console.error(`editor: ${why}`);
		return false;
	}
	loop.armed = true;
	M.active = true;
	return true;
}

async function guarded(): Promise<void> {
	if (loop.inFlight) return;
	loop.inFlight = true;
	try {
		await loop.run();
		// A new pick should reach the board now, not at the next poll.
		broadcast();
	} catch (err) {
		// `runEditor` never throws; this keeps a replaced run from stopping the timer.
		console.error('editor: run failed:', (err as Error).message);
	} finally {
		loop.inFlight = false;
	}
}

/** Called after every good states poll. The first call schedules the first run. */
export function editorStatesOk(): void {
	if (!loop.armed || loop.firstScheduled) return;
	loop.firstScheduled = true;
	const minutes = editorSettings().minutes;
	loop.first = setTimeout(() => {
		void guarded();
		loop.every = setInterval(() => void guarded(), intervalMs(minutes));
		(loop.every as unknown as { unref?: () => void }).unref?.();
	}, firstDelayMs());
	(loop.first as unknown as { unref?: () => void }).unref?.();
}

/** Stop the timers and forget the guards. */
export function stopEditor(): void {
	if (loop.first) clearTimeout(loop.first);
	if (loop.every) clearInterval(loop.every);
	loop.first = null;
	loop.every = null;
	loop.armed = false;
	loop.firstScheduled = false;
	loop.inFlight = false;
	M.active = false;
}

/** Whether the timer is armed (tests, /review). */
export function editorArmed(): boolean {
	return loop.armed;
}
