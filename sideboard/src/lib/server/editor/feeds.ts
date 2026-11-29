/**
 * Headlines from Home Assistant entities. Two shapes, both read from attributes the app already
 * holds (no URL is ever fetched):
 *  - a feedreader `event.<feed>` entity: the attribute `title` is the latest item, its state is the
 *    time of that item. It holds only the latest item.
 *  - a sensor whose attribute `titles` is a list of strings, newest first.
 */

import type { HaStates } from '#lib/types.ts';

/** Most titles taken in total, across every feed. */
export const MAX_TITLES = 8;
/** Characters kept of each title. */
export const MAX_TITLE_CHARS = 140;

// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g;

/** One title as a single line, cut to `MAX_TITLE_CHARS` characters on a whole character. */
export function cleanTitle(raw: unknown): string {
	if (typeof raw !== 'string') return '';
	const one = raw.replace(CONTROL, ' ').replace(/\s+/g, ' ').trim();
	return Array.from(one).slice(0, MAX_TITLE_CHARS).join('').trim();
}

interface Item {
	title: string;
	/** Newer is larger. */
	at: number;
	/** Position in the feeds list and then in the entity, so a tie keeps the configured order. */
	order: number;
}

function timeOf(state: { state?: unknown; last_updated?: unknown; last_changed?: unknown }): number {
	for (const v of [state.state, state.last_updated, state.last_changed]) {
		const t = typeof v === 'string' ? Date.parse(v) : NaN;
		if (Number.isFinite(t)) return t;
	}
	return 0;
}

/**
 * The newest titles of the configured feeds: at most `MAX_TITLES` in total, newest first, each cut to
 * `MAX_TITLE_CHARS`, the same title only once. A feed that is missing, unavailable or has neither
 * attribute gives nothing.
 */
export function readHeadlines(feedIds: readonly string[], states: HaStates): string[] {
	const items: Item[] = [];
	let order = 0;
	for (const id of feedIds) {
		const e = states[id];
		if (!e || e.state === 'unavailable') continue;
		const a = (e.attributes ?? {}) as Record<string, unknown>;
		const at = timeOf(e);
		const titles: unknown[] = [];
		if (typeof a.title === 'string') titles.push(a.title);
		if (Array.isArray(a.titles)) titles.push(...a.titles);
		for (let i = 0; i < titles.length; i++) {
			const title = cleanTitle(titles[i]);
			// A list is newest first, so each later title is a little older than the one before.
			if (title !== '') items.push({ title, at: at - i, order: order++ });
		}
	}
	items.sort((x, y) => y.at - x.at || x.order - y.order);
	const seen = new Set<string>();
	const out: string[] = [];
	for (const it of items) {
		const key = it.title.toLowerCase();
		if (seen.has(key)) continue;
		seen.add(key);
		out.push(it.title);
		if (out.length >= MAX_TITLES) break;
	}
	return out;
}
