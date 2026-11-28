import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LANG, getClientStrings, getHour12, getLang, getLocale, resolveLocale, resetLocale } from '#lib/server/i18n.ts';
import { setup, teardown } from '#lib/server/test-helpers.ts';

const AUTO = { language: null, timeFormat: 'auto' };

beforeEach(() => setup());
afterEach(() => {
	teardown();
	resetLocale();
});

describe('resolveLocale and hour12', () => {
	it('defaults to English, en-US and 12 hour', () => {
		resolveLocale(null, AUTO);
		expect(getLocale()).toBe('en-US');
		expect(getHour12()).toBe(true);
		expect(getLang()).toBe(LANG.en);
	});

	it('uses the Spanish table and its es-MX tag for "es"', () => {
		resolveLocale('es', AUTO);
		expect(getLang()).toBe(LANG.es);
		expect(getLocale()).toBe('es-MX');
		expect(getClientStrings().nextOut).toBe('PRÓXIMA SALIDA');
	});

	it('accepts es_MX style tags and upper case', () => {
		resolveLocale('ES_mx', AUTO);
		expect(getLang()).toBe(LANG.es);
	});

	it('lets config.language win over the HA language', () => {
		resolveLocale('en', { language: 'es', timeFormat: 'auto' });
		expect(getLang()).toBe(LANG.es);
	});

	it('keeps the full tag for date formatting when there is no string table', () => {
		resolveLocale('en-GB', AUTO);
		expect(getLang()).toBe(LANG.en);
		expect(getLocale()).toBe('en-gb');
		expect(getHour12()).toBe(false);
	});

	it('falls back to the English table for an unknown language', () => {
		resolveLocale('de', AUTO);
		expect(getLang()).toBe(LANG.en);
		expect(getLocale()).toBe('en-US');
	});

	it('derives hour12 from the locale when timeFormat is auto', () => {
		resolveLocale('en-US', AUTO);
		expect(getHour12()).toBe(true);
		resolveLocale('de-DE', AUTO);
		expect(getHour12()).toBe(false);
	});

	it('forces the clock style with timeFormat 12 or 24', () => {
		resolveLocale('en-GB', { language: null, timeFormat: '12' });
		expect(getHour12()).toBe(true);
		resolveLocale('en-US', { language: null, timeFormat: '24' });
		expect(getHour12()).toBe(false);
	});
});

describe('string tables', () => {
	it('ship exactly the plain-string entries as vm.strings', () => {
		resolveLocale(null, AUTO);
		const strings = getClientStrings();
		const plain = Object.entries(LANG.en)
			.filter(([, v]) => typeof v === 'string')
			.map(([k]) => k);
		expect(Object.keys(strings).sort()).toEqual(plain.sort());
		expect(strings.locale).toBe('en-US');
		expect(strings.moreAlertsTpl).toBe('+{n} more');
		expect(strings.conditions).toBeUndefined();
	});

	it('has the same keys, and the same kinds of value, in English and Spanish', () => {
		const kinds = (o: Record<string, unknown>) =>
			Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v])) as Record<string, string>;
		expect(kinds(LANG.es)).toEqual(kinds(LANG.en));
		expect(Object.keys(LANG.es.conditions).sort()).toEqual(Object.keys(LANG.en.conditions).sort());
		expect(Object.keys(LANG.es.kinds).sort()).toEqual(Object.keys(LANG.en.kinds).sort());
	});

	it('keeps the 1.x wording, em dashes included', () => {
		expect(LANG.en.adviceFreezing(30)).toBe("Big coat — it's 30° out.");
		expect(LANG.en.coAlert('Hall', 42)).toBe('Carbon monoxide — Hall 42 ppm');
		expect(LANG.es.waterLeak('garaje')).toBe('Fuga de agua — garaje');
	});
});
