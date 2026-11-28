import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { now, nowMs } from '#lib/server/clock.ts';
import { resolveLocale } from '#lib/server/i18n.ts';
import { setup, teardown } from '#lib/server/test-helpers.ts';
import {
	addDays,
	fmtClock,
	fmtDateLine,
	fmtHourBare,
	fmtHourLabel,
	localISODate,
	localMidnight,
	zoneOffset,
	zonedParts
} from '#lib/server/time.ts';

afterEach(teardown);

describe('frozen clock (D12)', () => {
	it('freezes now() and nowMs() at SIDEBOARD_NOW', () => {
		process.env.SIDEBOARD_NOW = '2026-03-11T19:00:00Z';
		expect(now().toISOString()).toBe('2026-03-11T19:00:00.000Z');
		expect(nowMs()).toBe(Date.parse('2026-03-11T19:00:00Z'));
		expect(nowMs()).toBe(nowMs());
	});

	it('returns a fresh Date each call', () => {
		process.env.SIDEBOARD_NOW = '2026-03-11T19:00:00Z';
		const a = now();
		a.setUTCFullYear(2000);
		expect(now().getUTCFullYear()).toBe(2026);
	});

	it('follows the real clock when unset, empty or not a date', () => {
		delete process.env.SIDEBOARD_NOW;
		expect(Math.abs(nowMs() - Date.now())).toBeLessThan(1000);
		process.env.SIDEBOARD_NOW = '';
		expect(Math.abs(nowMs() - Date.now())).toBeLessThan(1000);
		process.env.SIDEBOARD_NOW = 'not a date';
		expect(Math.abs(nowMs() - Date.now())).toBeLessThan(1000);
	});

	it('reaches the time helpers through their default parameter', () => {
		setup({ now: '2026-03-11T19:00:00Z' });
		expect(zonedParts()).toEqual({ y: 2026, mo: 3, d: 11, h: 13, mi: 0, s: 0 });
		expect(localISODate()).toBe('2026-03-11');
		expect(zoneOffset()).toBe('-06:00');
	});
});

describe('time helpers in America/Denver across a DST boundary', () => {
	beforeEach(() => setup());

	it('spring forward: 08:59Z is 01:59 MST, 09:00Z is 03:00 MDT', () => {
		const before = new Date('2026-03-08T08:59:00Z');
		const after = new Date('2026-03-08T09:00:00Z');
		expect(zonedParts(before)).toMatchObject({ d: 8, h: 1, mi: 59 });
		expect(zonedParts(after)).toMatchObject({ d: 8, h: 3, mi: 0 });
		expect(zoneOffset(before)).toBe('-07:00');
		expect(zoneOffset(after)).toBe('-06:00');
		expect(fmtClock(before)).toBe('1:59');
		expect(fmtClock(after)).toBe('3:00');
	});

	it('fall back: the 01:30 hour happens twice, an hour apart, with different offsets', () => {
		const first = new Date('2026-11-01T07:30:00Z');
		const second = new Date('2026-11-01T08:30:00Z');
		expect(zonedParts(first)).toMatchObject({ d: 1, h: 1, mi: 30 });
		expect(zonedParts(second)).toMatchObject({ d: 1, h: 1, mi: 30 });
		expect(zoneOffset(first)).toBe('-06:00');
		expect(zoneOffset(second)).toBe('-07:00');
	});

	it('localMidnight is right on an ordinary day and the day after a change', () => {
		expect(localMidnight(new Date('2026-03-11T19:00:00Z')).toISOString()).toBe(
			'2026-03-11T06:00:00.000Z'
		);
		expect(localMidnight(new Date('2026-01-15T19:00:00Z')).toISOString()).toBe(
			'2026-01-15T07:00:00.000Z'
		);
	});

	it('localMidnight keeps the 1.x quirk on the change day (offset taken at the given time)', () => {
		// Real midnight on 2026-03-08 is 07:00Z (still MST). 1.x uses the offset at 18:00Z (MDT): 06:00Z.
		expect(localMidnight(new Date('2026-03-08T18:00:00Z')).toISOString()).toBe(
			'2026-03-08T06:00:00.000Z'
		);
	});

	it('localISODate follows the zone, not UTC', () => {
		expect(localISODate(new Date('2026-03-12T02:00:00Z'))).toBe('2026-03-11');
		expect(localISODate(new Date('2026-03-12T07:00:00Z'))).toBe('2026-03-12');
	});

	it('addDays adds 24 hours', () => {
		expect(addDays(new Date('2026-03-11T19:00:00Z'), 1).toISOString()).toBe('2026-03-12T19:00:00.000Z');
	});
});

describe('formatters', () => {
	it('12 hour: clock without meridiem, hour labels as 3pm', () => {
		setup(); // fixture timeFormat is 12
		expect(fmtClock(new Date('2026-03-11T21:05:00Z'))).toBe('3:05');
		expect(fmtClock(new Date('2026-03-11T06:00:00Z'))).toBe('12:00');
		expect(fmtHourLabel(new Date('2026-03-11T21:00:00Z'))).toBe('3pm');
		expect(fmtHourLabel(new Date('2026-03-11T18:00:00Z'))).toBe('12pm');
		expect(fmtHourLabel(new Date('2026-03-11T06:00:00Z'))).toBe('12am');
		expect(fmtHourBare(0)).toBe('12');
		expect(fmtHourBare(14)).toBe('2');
	});

	it('24 hour: unpadded hour, 15:00 labels', () => {
		setup({ config: { timeFormat: '24' } });
		resolveLocale(null);
		expect(fmtClock(new Date('2026-03-11T21:05:00Z'))).toBe('15:05');
		expect(fmtClock(new Date('2026-03-11T13:05:00Z'))).toBe('7:05');
		expect(fmtHourLabel(new Date('2026-03-11T21:00:00Z'))).toBe('15:00');
		expect(fmtHourBare(14)).toBe('14');
	});

	it('date line is upper case, comma free, in the HA zone', () => {
		setup();
		expect(fmtDateLine(new Date('2026-11-28T19:00:00Z'))).toBe('SATURDAY NOVEMBER 28');
		// 02:00Z on the 29th is still the 28th in Denver.
		expect(fmtDateLine(new Date('2026-11-29T02:00:00Z'))).toBe('SATURDAY NOVEMBER 28');
	});
});
