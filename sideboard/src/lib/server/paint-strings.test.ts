import { afterEach, describe, expect, it } from 'vitest';
import { PAINT_STRINGS, paintStrings } from '#lib/server/paint-strings.ts';
import { safeLangTag } from '#lib/server/page-lang.ts';
import { LANG } from '#lib/server/i18n.ts';
import { setup, teardown } from '#lib/server/test-helpers.ts';

afterEach(teardown);

describe('paint strings', () => {
	it('have the same keys in English and Spanish', () => {
		expect(Object.keys(PAINT_STRINGS.es).sort()).toEqual(Object.keys(PAINT_STRINGS.en).sort());
		expect(Object.keys(PAINT_STRINGS.en).length).toBeGreaterThan(0);
	});

	it('are non-empty and have no em dash, en dash or hyphen', () => {
		for (const table of [PAINT_STRINGS.en, PAINT_STRINGS.es]) {
			for (const [key, value] of Object.entries(table)) {
				expect(value, key).not.toBe('');
				expect(value, key).not.toMatch(/[—–-]/);
			}
		}
	});

	it('Spanish differs from English for every key', () => {
		for (const key of Object.keys(PAINT_STRINGS.en) as (keyof typeof PAINT_STRINGS.en)[]) {
			expect(PAINT_STRINGS.es[key], key).not.toBe(PAINT_STRINGS.en[key]);
		}
	});

	it('are not in the 1.x tables, so parity of `strings` holds', () => {
		for (const key of Object.keys(PAINT_STRINGS.en)) {
			expect(Object.keys(LANG.en)).not.toContain(key);
			expect(Object.keys(LANG.es)).not.toContain(key);
		}
	});

	it('follow the resolved language', () => {
		setup();
		expect(paintStrings().windLabel).toBe('WIND');
		setup({ config: { language: 'es' } });
		expect(paintStrings().windLabel).toBe('VIENTO');
		setup({ config: { language: 'fr' } });
		expect(paintStrings().windLabel).toBe('WIND');
	});
});

describe('page language tag', () => {
	it('keeps a normal tag and strips anything that could break an attribute', () => {
		expect(safeLangTag('en-US')).toBe('en-US');
		expect(safeLangTag('es-MX')).toBe('es-MX');
		expect(safeLangTag('en" onload="x')).toBe('enonloadx');
		expect(safeLangTag('')).toBe('en');
		expect(safeLangTag('"<>')).toBe('en');
	});
});
