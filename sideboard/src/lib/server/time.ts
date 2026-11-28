/**
 * Time helpers. Ported from `legacy/server.js`. Everything is in the Home
 * Assistant time zone (`getHaMeta().tz`), and every default "now" comes from
 * the server clock (`clock.ts`) so the frozen clock (D12) reaches all of it.
 */

import { now } from '#lib/server/clock.ts';
import { getHour12, getLocale } from '#lib/server/i18n.ts';
import { getTz } from '#lib/server/state.ts';

export interface ZonedParts {
	y: number;
	mo: number;
	d: number;
	h: number;
	mi: number;
	s: number;
}

export function zonedParts(d: Date = now()): ZonedParts {
	const fmt = new Intl.DateTimeFormat('en-US', {
		timeZone: getTz(),
		year: 'numeric',
		month: '2-digit',
		day: '2-digit',
		hour: '2-digit',
		minute: '2-digit',
		second: '2-digit',
		hour12: false
	});
	const p: Record<string, string> = {};
	for (const { type, value } of fmt.formatToParts(d)) p[type] = value;
	return {
		y: +p.year,
		mo: +p.month,
		d: +p.day,
		h: +p.hour === 24 ? 0 : +p.hour,
		mi: +p.minute,
		s: +p.second
	};
}

/** UTC offset of the HA zone at `d`, as "+HH:MM" or "-HH:MM". */
export function zoneOffset(d: Date = now()): string {
	const fmt = new Intl.DateTimeFormat('en-US', { timeZone: getTz(), timeZoneName: 'longOffset' });
	const part = fmt.formatToParts(d).find((p) => p.type === 'timeZoneName');
	const m = part!.value.match(/GMT([+-]\d{2}:\d{2})?/);
	return m && m[1] ? m[1] : '+00:00';
}

export function localISODate(d: Date = now()): string {
	const { y, mo, d: day } = zonedParts(d);
	return `${y}-${String(mo).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/**
 * Local midnight of the day containing `d`. As in 1.x the offset is taken at
 * `d`, not at midnight, so on the two days a year the offset changes this is
 * an hour off for times after the change. Kept for parity.
 */
export function localMidnight(d: Date = now()): Date {
	return new Date(`${localISODate(d)}T00:00:00${zoneOffset(d)}`);
}

export function addDays(date: Date, n: number): Date {
	return new Date(date.getTime() + n * 86400000);
}

/** "7:30" in 12 hour mode (no AM or PM), "7:30" or "19:30" in 24 hour mode. */
export function fmtClock(d: Date): string {
	if (!getHour12()) {
		const { h, mi } = zonedParts(d);
		return `${h}:${String(mi).padStart(2, '0')}`;
	}
	return new Intl.DateTimeFormat('en-US', {
		timeZone: getTz(),
		hour: 'numeric',
		minute: '2-digit',
		hour12: true
	})
		.format(d)
		.replace(/\s?[AP]M/i, '');
}

/** "3pm" in 12 hour mode, "15:00" in 24 hour mode. */
export function fmtHourLabel(d: Date): string {
	const h = zonedParts(d).h;
	if (!getHour12()) return `${h}:00`;
	const twelve = h % 12 === 0 ? 12 : h % 12;
	return `${twelve}${h < 12 ? 'am' : 'pm'}`;
}

/** Bare hour for "until N" phrasing: "2" (12h) or "14" (24h). */
export function fmtHourBare(h: number): string {
	return getHour12() ? String(h % 12 === 0 ? 12 : h % 12) : String(h);
}

/**
 * The 1.x client `fmtDateLine`, moved to the server: long weekday, day and
 * long month in the viewmodel locale and the HA time zone, commas removed,
 * upper-cased. "SATURDAY NOVEMBER 28" for en-US.
 */
export function fmtDateLine(d: Date = now()): string {
	return new Intl.DateTimeFormat(getLocale(), {
		timeZone: getTz(),
		weekday: 'long',
		day: 'numeric',
		month: 'long'
	})
		.format(d)
		.replace(/,/g, '')
		.toUpperCase();
}
