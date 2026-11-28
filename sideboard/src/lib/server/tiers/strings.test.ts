import { describe, expect, it } from 'vitest';
import { TIER_STRINGS, tierStrings, type TierStrings } from './strings.ts';

const DASHES = /[\u2013\u2014]/;

/** Call every template with sample arguments so the whole table can be scanned. */
function render(table: TierStrings): string[] {
	const out: string[] = [];
	for (const [key, value] of Object.entries(table)) {
		if (typeof value === 'string') {
			out.push(value);
			continue;
		}
		const fn = value as (...args: unknown[]) => string;
		switch (key) {
			case 'sensorLabel':
				for (const k of ['leak', 'co', 'smoke']) out.push(fn(k));
				break;
			case 'aqiBand':
				for (const b of ['poor', 'unhealthy', 'veryUnhealthy']) out.push(fn(b));
				break;
			case 'hours':
			case 'days':
				for (const n of [1, 2, 30]) out.push(fn(n));
				break;
			default:
				out.push(fn('a', 'b', 'c'), fn('a', 3, 'c'));
		}
	}
	return out;
}

describe('tier strings', () => {
	it('English and Spanish have exactly the same keys', () => {
		expect(Object.keys(TIER_STRINGS.es).sort()).toEqual(Object.keys(TIER_STRINGS.en).sort());
		expect(Object.keys(TIER_STRINGS.en).length).toBeGreaterThan(10);
	});

	it('every key is the same type in both languages', () => {
		for (const k of Object.keys(TIER_STRINGS.en) as (keyof TierStrings)[]) {
			expect(typeof TIER_STRINGS.es[k]).toBe(typeof TIER_STRINGS.en[k]);
		}
	});

	it('no string in either language contains an em dash or an en dash', () => {
		for (const lang of ['en', 'es'] as const) {
			const rendered = render(TIER_STRINGS[lang]);
			expect(rendered.length).toBeGreaterThan(20);
			for (const s of rendered) expect(s, `${lang}: ${s}`).not.toMatch(DASHES);
		}
	});

	it('Spanish differs from English for every template', () => {
		const en = render(TIER_STRINGS.en);
		const es = render(TIER_STRINGS.es);
		expect(es).toHaveLength(en.length);
		en.forEach((s, i) => expect(es[i], s).not.toBe(s));
	});

	it('tierStrings picks by primary subtag and falls back to English', () => {
		expect(tierStrings('es')).toBe(TIER_STRINGS.es);
		expect(tierStrings('es-MX')).toBe(TIER_STRINGS.es);
		expect(tierStrings('ES_es')).toBe(TIER_STRINGS.es);
		expect(tierStrings('en-US')).toBe(TIER_STRINGS.en);
		expect(tierStrings('de')).toBe(TIER_STRINGS.en);
		expect(tierStrings(null)).toBe(TIER_STRINGS.en);
		expect(tierStrings(undefined)).toBe(TIER_STRINGS.en);
	});

	it('singular and plural units', () => {
		expect(TIER_STRINGS.en.hours(1)).toBe('1 hour');
		expect(TIER_STRINGS.en.days(2)).toBe('2 days');
		expect(TIER_STRINGS.es.hours(1)).toBe('1 hora');
		expect(TIER_STRINGS.es.days(1)).toBe('1 día');
	});
});
