/**
 * What /review shows: the editor's state and its last runs. Read only. The key is reported as set
 * or not set and is never read into the result.
 */

import { editorSettings, getConfig } from '#lib/server/config.ts';
import { recentRuns } from '#lib/server/editor/files.ts';
import { editorArmed, offCode } from '#lib/server/editor/loop.ts';
import { M } from '#lib/server/editor/memory.ts';
import { editorDirs } from '#lib/server/editor/run.ts';
import type { RunRecord } from '#lib/server/editor/types.ts';

export interface EditorStatus {
	mode: string;
	model: string;
	/** Host and port of the endpoint: no path, no user, no query. */
	host: string;
	minutes: number;
	keySet: boolean;
	/** True while the timer is armed. */
	running: boolean;
	/** Why it is not running although the mode is not off, or null. */
	problem: 'no_model' | 'bad_key' | null;
	configDir: string;
	dataDir: string;
	last: RunRecord | null;
}

/** The host of an endpoint URL, or the word `invalid`. Never the path, a user name or a query. */
export function hostOf(url: string): string {
	try {
		return new URL(url).host || 'invalid';
	} catch {
		return 'invalid';
	}
}

export function editorStatus(): EditorStatus {
	const c = getConfig();
	const e = editorSettings(c);
	const dirs = editorDirs();
	return {
		mode: e.mode,
		model: e.model,
		host: hostOf(e.url),
		minutes: e.minutes,
		keySet: e.key !== '',
		running: editorArmed(),
		problem: offCode(c),
		configDir: dirs.config.path,
		dataDir: dirs.data.path,
		last: M.lastRun
	};
}

/** The newest `n` runs, newest first. */
export function reviewRuns(n = 40): RunRecord[] {
	return recentRuns(editorDirs().data.path, n);
}
