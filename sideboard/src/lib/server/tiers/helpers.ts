/**
 * Small pure helpers for the tier checks. Copied from the 1.x server
 * (`numeric`, `cleanName`) so this directory imports nothing from the rest of
 * `src/lib/server/`. No I/O, no clock, no logging.
 */

/** 1.x `numeric`: parseFloat, null when it is not a finite number. */
export function numeric(v: unknown): number | null {
	const n = parseFloat(String(v));
	return Number.isFinite(n) ? n : null;
}

/** A finite number as-is, otherwise null. Used for config thresholds, so `null` and junk mean "off". */
export function finite(v: unknown): number | null {
	return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

/**
 * 1.x `cleanName`: integrations stutter ("Side Door Door"). Drop any word that
 * already appeared, so names read like a person wrote them.
 */
export function cleanName(raw: unknown): string {
	const text = String(raw ?? '');
	const seen = new Set<string>();
	const words = text.split(/\s+/).filter((w) => {
		const k = w.toLowerCase().replace(/[^a-z0-9]/g, '');
		if (!k) return true;
		if (seen.has(k)) return false;
		seen.add(k);
		return true;
	});
	return words.join(' ') || text;
}

/** "HH:MM" to minutes since midnight, or the fallback when it does not parse. */
export function hhmmToMin(s: unknown, fallback: number): number {
	const m = /^\s*(\d{1,2}):(\d{2})\s*$/.exec(String(s ?? ''));
	if (!m) return fallback;
	const h = Number(m[1]);
	const mi = Number(m[2]);
	if (h > 24 || mi > 59) return fallback;
	return h * 60 + mi;
}

/** Local hour and minute of `d` in `tz`. Falls back to UTC for an unknown zone. Null for an invalid date. */
export function zonedHourMinute(d: Date, tz: string): { h: number; mi: number } | null {
	if (!Number.isFinite(d.getTime())) return null;
	const read = (zone: string) => {
		const parts = new Intl.DateTimeFormat('en-US', {
			timeZone: zone,
			hour: 'numeric',
			minute: 'numeric',
			hourCycle: 'h23'
		}).formatToParts(d);
		const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
		return { h: get('hour') % 24, mi: get('minute') };
	};
	try {
		return read(tz);
	} catch {
		try {
			return read('UTC');
		} catch {
			return null;
		}
	}
}

/**
 * Clock time for text, as 1.x `fmtClock` plus its AM/PM suffix: "9:15 PM" in
 * 12 hour mode, "21:15" in 24 hour mode (hour not padded, as on the board).
 */
export function clockText(d: Date, tz: string, hour12: boolean): string | null {
	const p = zonedHourMinute(d, tz);
	if (!p) return null;
	const mm = String(p.mi).padStart(2, '0');
	if (!hour12) return `${p.h}:${mm}`;
	return `${p.h % 12 || 12}:${mm} ${p.h >= 12 ? 'PM' : 'AM'}`;
}

/** True when minute-of-day `t` is in [start, end). A range with start after end wraps midnight. Equal bounds are empty. */
export function inRange(t: number, start: number, end: number): boolean {
	if (start === end) return false;
	return start < end ? t >= start && t < end : t >= start || t < end;
}
