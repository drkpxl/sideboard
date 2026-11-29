/**
 * What the editor remembers between runs, in memory only: the last valid pick (the line the board may
 * show), the fingerprint of the last good run's input, and the last run for /review. The log on disk
 * is `files.ts`. Nothing here imports the rest of the server, so `layout.ts` can read it.
 */

import { nowMs } from '#lib/server/clock.ts';
import type { HeldPick, RunRecord } from '#lib/server/editor/types.ts';

interface Memory {
	/** The last valid, non-null pick. A later run that picks nothing does not clear it: it expires. */
	held: HeldPick | null;
	/** Hash of the input of the last run that gave a valid answer. */
	lastHash: string | null;
	/** The last run of any kind, skipped or not. */
	lastRun: RunRecord | null;
	/** True while the timer is armed. */
	active: boolean;
	/** Why the editor is not running, when it is configured on but cannot run. */
	offReason: string | null;
}

const fresh = (): Memory => ({ held: null, lastHash: null, lastRun: null, active: false, offReason: null });

export const M: Memory = fresh();

/** Forget everything (tests). */
export function resetMemory(): void {
	Object.assign(M, fresh());
}

/** The held pick when it has not expired, else null. */
export function liveHeldPick(at: number = nowMs()): HeldPick | null {
	if (!M.held) return null;
	const until = Date.parse(M.held.until);
	return Number.isFinite(until) && until > at ? M.held : null;
}
