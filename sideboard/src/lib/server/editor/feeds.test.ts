import { describe, expect, it } from 'vitest';
import { MAX_TITLES, MAX_TITLE_CHARS, cleanTitle, readHeadlines } from '#lib/server/editor/feeds.ts';
import { applyStatesPoll, getStates, trackedIds } from '#lib/server/state.ts';
import { haState, setup, teardown } from '#lib/server/test-helpers.ts';
import type { HaStates } from '#lib/types.ts';

const states = (...list: ReturnType<typeof haState>[]): HaStates => Object.fromEntries(list.map((s) => [s.entity_id, s]));

describe('the two feed shapes', () => {
	it('reads the title of a feedreader event, whose state is the time of the latest item', () => {
		const s = states(
			haState('event.test_feed', '2026-03-11T18:00:00+00:00', {
				title: 'Test headline',
				description: 'Test description',
				link: 'https://example.test/a',
				event_type: 'feedreader'
			})
		);
		expect(readHeadlines(['event.test_feed'], s)).toEqual(['Test headline']);
	});

	it('reads a list of titles from a sensor, in the order given (newest first)', () => {
		const s = states(haState('sensor.test_titles', '3', { titles: ['Newest', 'Middle', 'Oldest'] }));
		expect(readHeadlines(['sensor.test_titles'], s)).toEqual(['Newest', 'Middle', 'Oldest']);
	});

	it('never takes a link or a description, only titles', () => {
		const s = states(
			haState('event.test_feed', '2026-03-11T18:00:00+00:00', {
				title: 'Test headline',
				description: 'Test description',
				link: 'https://example.test/a'
			})
		);
		const out = JSON.stringify(readHeadlines(['event.test_feed'], s));
		expect(out).not.toContain('example.test');
		expect(out).not.toContain('description');
	});

	it('puts the feeds in newest first order across entities', () => {
		const s = states(
			haState('event.test_old', '2026-03-11T08:00:00+00:00', { title: 'Old story' }),
			haState('event.test_new', '2026-03-11T18:00:00+00:00', { title: 'New story' }),
			haState('sensor.test_mid', '2026-03-11T12:00:00+00:00', { titles: ['Mid one', 'Mid two'] })
		);
		expect(readHeadlines(['event.test_old', 'event.test_new', 'sensor.test_mid'], s)).toEqual([
			'New story',
			'Mid one',
			'Mid two',
			'Old story'
		]);
	});

	it('keeps the configured order for entities with no time', () => {
		const s = states(
			haState('sensor.test_a', 'ok', { titles: ['A1'] }, { last_updated: 'bad', last_changed: 'bad' }),
			haState('sensor.test_b', 'ok', { titles: ['B1'] }, { last_updated: 'bad', last_changed: 'bad' })
		);
		expect(readHeadlines(['sensor.test_a', 'sensor.test_b'], s)).toEqual(['A1', 'B1']);
	});
});

describe('the limits', () => {
	it('takes at most eight titles in total', () => {
		const titles = Array.from({ length: 12 }, (_, i) => `Story number ${i + 1}`);
		const s = states(haState('sensor.test_titles', '12', { titles }));
		const out = readHeadlines(['sensor.test_titles'], s);
		expect(MAX_TITLES).toBe(8);
		expect(out).toHaveLength(8);
		expect(out[0]).toBe('Story number 1');
		expect(out[7]).toBe('Story number 8');
	});

	it('takes eight in total across feeds, not eight each', () => {
		const a = Array.from({ length: 6 }, (_, i) => `A${i}`);
		const b = Array.from({ length: 6 }, (_, i) => `B${i}`);
		const s = states(
			haState('sensor.test_a', 'x', { titles: a }, { last_updated: '2026-03-11T12:00:00+00:00' }),
			haState('sensor.test_b', 'x', { titles: b }, { last_updated: '2026-03-11T11:00:00+00:00' })
		);
		expect(readHeadlines(['sensor.test_a', 'sensor.test_b'], s)).toEqual([...a, 'B0', 'B1']);
	});

	it('cuts each title to 140 characters, on whole characters', () => {
		const s = states(haState('sensor.test_titles', '2', { titles: ['x'.repeat(300), '\u{1D54F}'.repeat(200)] }));
		const [a, b] = readHeadlines(['sensor.test_titles'], s);
		expect(MAX_TITLE_CHARS).toBe(140);
		expect(Array.from(a)).toHaveLength(140);
		expect(Array.from(b)).toHaveLength(140);
	});

	it('does not repeat a title, ignoring case', () => {
		const s = states(
			haState('event.test_feed', '2026-03-11T18:00:00+00:00', { title: 'Same story' }),
			haState('sensor.test_titles', 'x', { titles: ['SAME STORY', 'Other story'] }, { last_updated: '2026-03-11T17:00:00+00:00' })
		);
		expect(readHeadlines(['event.test_feed', 'sensor.test_titles'], s)).toEqual(['Same story', 'Other story']);
	});
});

describe('what is skipped', () => {
	it('skips a feed that is missing, unavailable, or has neither attribute', () => {
		const s = states(
			haState('event.test_gone', 'unavailable', { title: 'Hidden' }),
			haState('sensor.test_plain', '4', { friendly_name: 'Plain' }),
			haState('sensor.test_ok', '1', { titles: ['Shown'] })
		);
		expect(readHeadlines(['event.test_missing', 'event.test_gone', 'sensor.test_plain', 'sensor.test_ok'], s)).toEqual(['Shown']);
	});

	it('skips titles that are not strings or are blank, and a titles value that is not a list', () => {
		const s = states(
			haState('sensor.test_a', 'x', { titles: ['Good', 4, null, '   ', { a: 1 }, 'Also good'] }),
			haState('sensor.test_b', 'x', { titles: 'not a list' }),
			haState('event.test_c', '2026-03-11T18:00:00+00:00', { title: 7 })
		);
		expect(readHeadlines(['sensor.test_a', 'sensor.test_b', 'event.test_c'], s)).toEqual(['Good', 'Also good']);
	});

	it('gives nothing for no feeds', () => {
		expect(readHeadlines([], {})).toEqual([]);
	});
});

describe('cleanTitle', () => {
	it('makes one line without control characters', () => {
		expect(cleanTitle('  two\nlines\tand\u0000 more  ')).toBe('two lines and more');
		expect(cleanTitle(4)).toBe('');
	});
});

describe('the feeds are tracked by the app', () => {
	it('tracks the configured feeds, and keeps their attributes on the server', () => {
		setup({ now: '2026-03-11T19:00:00Z', config: { newsFeeds: ['event.test_feed', 'sensor.test_titles'] } });
		expect(trackedIds()).toEqual(expect.arrayContaining(['event.test_feed', 'sensor.test_titles']));
		applyStatesPoll([
			haState('event.test_feed', '2026-03-11T18:00:00+00:00', { title: 'Test headline', link: 'https://example.test/a', event_type: 'feedreader' }),
			haState('sensor.test_titles', '2', { titles: ['One', 'Two'] }),
			haState('event.test_other_feed', '2026-03-11T18:00:00+00:00', { title: 'Not configured' })
		]);
		const s = getStates();
		expect(s['event.test_feed'].attributes).toMatchObject({ title: 'Test headline', event_type: 'feedreader' });
		expect(s['sensor.test_titles'].attributes).toEqual({ titles: ['One', 'Two'] });
		expect(s).not.toHaveProperty('event.test_other_feed');
		// What the app tracked is what the reader reads.
		expect(readHeadlines(['event.test_feed', 'sensor.test_titles'], s)).toEqual(['Test headline', 'One', 'Two']);
		teardown();
	});

	it('tracks no feed when none is configured, and a feed once even when it is listed twice', () => {
		setup({ now: '2026-03-11T19:00:00Z' });
		expect(trackedIds().some((id) => id.startsWith('event.'))).toBe(false);
		setup({ now: '2026-03-11T19:00:00Z', config: { newsFeeds: ['sensor.test_radon', 'sensor.test_radon'] } });
		expect(trackedIds().filter((id) => id === 'sensor.test_radon')).toHaveLength(1);
		teardown();
	});
});
