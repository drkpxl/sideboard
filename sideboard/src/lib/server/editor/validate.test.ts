import { describe, expect, it } from 'vitest';
import type { Candidate } from '#lib/server/editor/types.ts';
import {
	MAX_MINUTES,
	MIN_MINUTES,
	extractJson,
	holdPick,
	replaceDashes,
	validateAnswer
} from '#lib/server/editor/validate.ts';

const SENT = new Set(['weather:now', 'calendar:today:abc', 'headline:1f2e3d4c']);
const SHOWN = ['Wind Warning until 7:00 PM', 'Leak detected: garage'];

const ok = (raw: unknown, shown: readonly string[] = SHOWN) => validateAnswer(raw, SENT, shown);
const pick = (over: Record<string, unknown> = {}) => ({
	pick: { id: 'weather:now', text: 'Take an umbrella today', minutes: 60, ...over },
	near: [],
	why: 'Rain this afternoon'
});

describe('extractJson', () => {
	it('reads a bare object', () => {
		expect(extractJson('{"pick": null}')).toEqual({ pick: null });
	});

	it('reads an object inside a code fence, with a sentence before and after', () => {
		const text = 'Sure, here you go:\n```json\n{"pick": null, "why": "quiet day"}\n```\nLet me know.';
		expect(extractJson(text)).toEqual({ pick: null, why: 'quiet day' });
	});

	it('reads an object after a sentence with no fence', () => {
		expect(extractJson('My answer is {"pick": null} and that is it.')).toEqual({ pick: null });
	});

	it('takes the first object when there are two', () => {
		expect(extractJson('{"a": 1} then {"b": 2}')).toEqual({ a: 1 });
	});

	it('is not fooled by braces and quotes inside strings', () => {
		expect(extractJson('{"why": "a } brace and a \\" quote", "pick": null}')).toEqual({
			why: 'a } brace and a " quote',
			pick: null
		});
	});

	it('skips a first brace that is not JSON and finds the object after it', () => {
		expect(extractJson('use {curly} words, then {"pick": null}')).toEqual({ pick: null });
	});

	it('skips a think block', () => {
		expect(extractJson('<think>maybe {"pick": {"id": "x"}}</think>{"pick": null}')).toEqual({ pick: null });
	});

	it('gives null for no object, an array, or an unfinished object', () => {
		expect(extractJson('nothing here')).toBeNull();
		expect(extractJson('[1, 2, 3]')).toBeNull();
		expect(extractJson('{"pick": null')).toBeNull();
		expect(extractJson('')).toBeNull();
	});
});

describe('validateAnswer: the shape', () => {
	it('accepts a pick of a sent id, and trims the text', () => {
		const r = ok(pick({ text: '  Take an umbrella today  ' }));
		expect(r).toEqual({
			ok: true,
			answer: { pick: { id: 'weather:now', text: 'Take an umbrella today', minutes: 60 }, near: [], why: 'Rain this afternoon' }
		});
	});

	it('accepts no pick', () => {
		expect(ok({ pick: null, near: [], why: 'Nothing stands out' })).toEqual({
			ok: true,
			answer: { pick: null, near: [], why: 'Nothing stands out' }
		});
	});

	it('needs the pick key: a missing one is invalid, null is not', () => {
		expect(ok({ near: [], why: 'x' }).ok).toBe(false);
		expect(ok({ pick: null }).ok).toBe(true);
	});

	it('lets near and why be left out', () => {
		expect(ok({ pick: null })).toEqual({ ok: true, answer: { pick: null, near: [], why: '' } });
	});

	it.each([null, 'text', 4, [], [{ pick: null }]])('rejects %j as the whole answer', (raw) => {
		expect(ok(raw).ok).toBe(false);
	});

	it('ignores unknown keys', () => {
		const r = ok({ ...pick(), mood: 'cheerful', extra: { a: 1 } });
		expect(r.ok).toBe(true);
		expect(JSON.stringify(r)).not.toContain('mood');
		const nested = ok({ pick: { id: 'weather:now', text: 'Rain soon', minutes: 30, color: 'red' }, near: [] });
		expect(nested.ok && nested.answer.pick).toEqual({ id: 'weather:now', text: 'Rain soon', minutes: 30 });
	});

	it('rejects a pick that is not null or an object', () => {
		for (const p of ['weather:now', 3, true, ['weather:now']]) expect(ok({ pick: p }).ok).toBe(false);
	});
});

describe('validateAnswer: the ids', () => {
	it('rejects a pick id that was not sent', () => {
		const r = ok(pick({ id: 'weather:other' }));
		expect(r.ok).toBe(false);
		expect(!r.ok && r.error).toMatch(/id/);
	});

	it('rejects a pick id that is missing or not a string', () => {
		expect(ok(pick({ id: undefined })).ok).toBe(false);
		expect(ok(pick({ id: 7 })).ok).toBe(false);
	});

	it('rejects a near id that was not sent', () => {
		expect(ok({ pick: null, near: [{ id: 'weather:other', why: 'close' }] }).ok).toBe(false);
	});

	it('accepts near ids that were sent', () => {
		const r = ok({ pick: null, near: [{ id: 'calendar:today:abc', why: 'Close call' }, { id: 'headline:1f2e3d4c', why: 'Dull' }] });
		expect(r.ok && r.answer.near).toEqual([
			{ id: 'calendar:today:abc', why: 'Close call' },
			{ id: 'headline:1f2e3d4c', why: 'Dull' }
		]);
	});
});

describe('validateAnswer: the text of the pick', () => {
	it('accepts 60 characters and rejects 61', () => {
		expect(ok(pick({ text: 'x'.repeat(60) })).ok).toBe(true);
		const r = ok(pick({ text: 'x'.repeat(61) }));
		expect(r.ok).toBe(false);
		expect(!r.ok && r.error).toMatch(/61/);
	});

	it('counts characters, not code units', () => {
		expect(ok(pick({ text: '\u00e9'.repeat(60) })).ok).toBe(true);
		expect(ok(pick({ text: '\u{1D54F}'.repeat(60) })).ok).toBe(true);
	});

	it('rejects an empty or blank text, or one that is not a string', () => {
		expect(ok(pick({ text: '' })).ok).toBe(false);
		expect(ok(pick({ text: '   ' })).ok).toBe(false);
		expect(ok(pick({ text: 5 })).ok).toBe(false);
		expect(ok(pick({ text: undefined })).ok).toBe(false);
	});

	it.each(['two\nlines', 'tab\there', 'bell\u0007', 'nul\u0000', 'del\u007f', 'sep\u2028line', 'c1\u0085x'])(
		'rejects a control character: %j',
		(text) => {
			expect(ok(pick({ text })).ok).toBe(false);
		}
	);

	it.each([
		'Read https://example.test/a now',
		'See http://example.test',
		'Go to www.example.test today',
		'Visit example.com for news',
		'Try bbc.co and see'
	])('rejects a URL: %s', (text) => {
		expect(ok(pick({ text })).ok).toBe(false);
	});

	it('does not mistake an ordinary sentence for a URL', () => {
		expect(ok(pick({ text: 'Dentist at 3:30, leave by 3.' })).ok).toBe(true);
		expect(ok(pick({ text: 'Rain by 4 p.m. today.' })).ok).toBe(true);
	});

	it('rejects an emoji', () => {
		expect(ok(pick({ text: 'Rain soon \u2614' })).ok).toBe(false);
		expect(ok(pick({ text: 'Rain soon \u{1F327}' })).ok).toBe(false);
	});

	it('turns an em dash and an en dash into a comma', () => {
		const a = ok(pick({ text: 'Soccer \u2014 5 PM' }));
		expect(a.ok && a.answer.pick?.text).toBe('Soccer, 5 PM');
		const b = ok(pick({ text: 'Soccer\u20135 PM' }));
		expect(b.ok && b.answer.pick?.text).toBe('Soccer, 5 PM');
		expect(replaceDashes('a \u2013 b \u2014 c')).toBe('a, b, c');
	});

	it('measures the length after the dashes are replaced', () => {
		// 29 + a dash with spaces (3 characters) + 29 = 61 before, 60 after (', ' is 2).
		const text = `${'a'.repeat(29)} \u2014 ${'b'.repeat(29)}`;
		expect(Array.from(text).length).toBe(61);
		expect(ok(pick({ text })).ok).toBe(true);
	});

	it('rejects a text equal, ignoring case and spacing, to a line the board already shows', () => {
		for (const text of ['Leak detected: garage', 'LEAK DETECTED: GARAGE', '  leak   detected: garage  ']) {
			const r = ok(pick({ text }));
			expect(r.ok, text).toBe(false);
			expect(!r.ok && r.error).toMatch(/already shows/);
		}
		expect(ok(pick({ text: 'Wind Warning until 7:00 PM' })).ok).toBe(false);
	});

	it('accepts a text that only contains a shown line, or when nothing is shown', () => {
		expect(ok(pick({ text: 'Leak detected: garage, again' })).ok).toBe(true);
		expect(ok(pick({ text: 'Leak detected: garage' }), []).ok).toBe(true);
	});

	it('also checks a text that only matches once its dash is replaced', () => {
		expect(ok(pick({ text: 'Leak detected \u2014 garage' }), ['Leak detected, garage']).ok).toBe(false);
	});
});

describe('validateAnswer: the minutes', () => {
	it('clamps to 15 to 240', () => {
		const m = (minutes: unknown) => {
			const r = ok(pick({ minutes }));
			return r.ok ? r.answer.pick?.minutes : null;
		};
		expect(MIN_MINUTES).toBe(15);
		expect(MAX_MINUTES).toBe(240);
		expect(m(1)).toBe(15);
		expect(m(0)).toBe(15);
		expect(m(-30)).toBe(15);
		expect(m(15)).toBe(15);
		expect(m(90)).toBe(90);
		expect(m(240)).toBe(240);
		expect(m(241)).toBe(240);
		expect(m(100000)).toBe(240);
		expect(m(59.6)).toBe(60);
	});

	it('rejects minutes that are missing, text or not finite', () => {
		for (const minutes of [undefined, '60', null, NaN, Infinity, {}, [60]]) expect(ok(pick({ minutes })).ok, String(minutes)).toBe(false);
	});
});

describe('validateAnswer: near and why', () => {
	const near = (n: unknown) => ok({ pick: null, near: n });

	it('accepts up to 3 near misses and rejects 4', () => {
		const item = (i: number) => ({ id: 'weather:now', why: `reason ${i}` });
		expect(near([item(1), item(2), item(3)]).ok).toBe(true);
		expect(near([item(1), item(2), item(3), item(4)]).ok).toBe(false);
	});

	it('limits each near reason to 80 characters', () => {
		expect(near([{ id: 'weather:now', why: 'y'.repeat(80) }]).ok).toBe(true);
		expect(near([{ id: 'weather:now', why: 'y'.repeat(81) }]).ok).toBe(false);
	});

	it('rejects near that is not a list, or entries that are not objects with a why', () => {
		expect(near('weather:now').ok).toBe(false);
		expect(near({ id: 'weather:now', why: 'x' }).ok).toBe(false);
		expect(near(['weather:now']).ok).toBe(false);
		expect(near([null]).ok).toBe(false);
		expect(near([{ id: 'weather:now' }]).ok).toBe(false);
		expect(near([{ id: 'weather:now', why: 4 }]).ok).toBe(false);
	});

	it('limits why to 120 characters and needs a string', () => {
		expect(ok({ pick: null, why: 'w'.repeat(120) }).ok).toBe(true);
		expect(ok({ pick: null, why: 'w'.repeat(121) }).ok).toBe(false);
		expect(ok({ pick: null, why: 4 }).ok).toBe(false);
		expect(ok({ pick: null, why: null }).ok).toBe(false);
	});

	it('replaces dashes in the reasons, which are only logged', () => {
		const r = ok({ pick: null, near: [{ id: 'weather:now', why: 'close \u2014 but dull' }], why: 'a \u2013 b' });
		expect(r.ok && r.answer.near[0].why).toBe('close, but dull');
		expect(r.ok && r.answer.why).toBe('a, b');
	});
});

describe('holdPick', () => {
	const candidates: Candidate[] = [{ id: 'calendar:today:abc', kind: 'calendar', text: 'Today at 3:30 PM: Dentist' }];

	it('gives the pick its kind and the time it stops being worth showing', () => {
		const held = holdPick({ id: 'calendar:today:abc', text: 'Dentist at 3:30', minutes: 90 }, candidates, new Date('2026-03-11T19:00:00Z'));
		expect(held).toEqual({
			id: 'calendar:today:abc',
			text: 'Dentist at 3:30',
			minutes: 90,
			kind: 'calendar',
			until: '2026-03-11T20:30:00.000Z'
		});
	});

	it('gives null for an id that is not a candidate', () => {
		expect(holdPick({ id: 'nope', text: 'x', minutes: 30 }, candidates, new Date())).toBeNull();
	});
});
