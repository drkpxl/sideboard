/**
 * The server clock (D12). When `SIDEBOARD_NOW` is set to an ISO instant the
 * clock is frozen at that instant: tests only. Every place that needs "now"
 * in polling and derivation calls this module, never `new Date()` or
 * `Date.now()` with no argument.
 */

/** The frozen instant in ms, or null when the clock is live (or the value is not a date). */
function frozenMs(): number | null {
	const raw = process.env.SIDEBOARD_NOW;
	if (!raw) return null;
	const ms = Date.parse(raw);
	return Number.isFinite(ms) ? ms : null;
}

export function nowMs(): number {
	return frozenMs() ?? Date.now();
}

/** A fresh `Date` each call, so callers may keep or mutate it. */
export function now(): Date {
	return new Date(nowMs());
}

/**
 * Log, once at start, that the clock is frozen, or that `SIDEBOARD_NOW` is set but is not a date
 * (the clock then stays live). Silent when it is unset. Call it once; `nowMs` never logs.
 */
export function logClockMode(): void {
	const raw = process.env.SIDEBOARD_NOW;
	if (!raw) return;
	const ms = frozenMs();
	if (ms === null) console.error(`SIDEBOARD_NOW is set but is not a date: the clock stays live`);
	else console.log(`clock frozen at ${new Date(ms).toISOString()}`);
}
