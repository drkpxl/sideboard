/**
 * New in v3: the digest and the model loop that drive the LLM-first board.
 *
 * Every `llm.intervalMin` minutes the board builds a digest of the configured
 * entities (plus calendars, forecasts and news feed titles), asks the model to
 * compose the calm screen, validates the answer in code, and holds it until
 * the next good answer. Safety is never the model's call: the Emergency and
 * Act now tiers are computed in code (tiers/index.ts) and preempt whatever the
 * model composed.
 */

import { createHash } from 'node:crypto';
import { now, nowMs } from '#lib/server/clock.ts';
import { getConfig } from '#lib/server/config.ts';
import { timedEvents } from '#lib/server/derive.ts';
import { ha } from '#lib/server/ha.ts';
import { getHour12, getLocale, getLang } from '#lib/server/i18n.ts';
import {
	S,
	ent,
	getCalToday,
	getCalTomorrow,
	getDaily,
	getHaLink,
	getHaMeta,
	getNwsAlerts,
	getStates,
	getTz,
	trackedIds,
	type CalEvent
} from '#lib/server/state.ts';
import { localISODate, fmtClock } from '#lib/server/time.ts';
import type { HaState, HaStates, LlmConfig } from '#lib/types.ts';

// --------------------------------------------------------------------------- types

/** One entity row in the digest. */
export interface DigestEntity {
	id: string;
	name: string;
	state: string;
	unit: string;
	/** `last_changed` as ISO, so the model can judge freshness. */
	changed: string;
}

/** One calendar event in the digest. */
export interface DigestEvent {
	calendar: string;
	summary: string;
	/** ISO start, or the all-day date. */
	start: string;
	allDay: boolean;
	/** "10:30 AM" in the HA zone, or the date for all-day. Null when unparseable. */
	at: string | null;
	/** True when this event starts after now. */
	upcoming: boolean;
}

/** The next timed event today, computed in code so the model cannot mislabel it. */
export interface NextEvent {
	summary: string;
	at: string | null;
	iso: string;
}

	/** One forecast day. */
	export interface DigestForecast {
		date: string;
		condition: string;
		high: number | null;
		low: number | null;
		rain_pct: number | null;
	}

/** Sun window flag: true within 15 minutes after sunrise or before sunset. */
export interface DigestSun {
	sunrise: string | null;
	sunset: string | null;
	/** True when now is within 15 min after sunrise or 15 min before sunset. */
	light_window: boolean;
}

/** The whole digest, as sent. */
export interface Digest {
	at: string;
	zone: string;
	locale: string;
	language: string;
	hour12: boolean;
	ha_ok: boolean;
	safety: string[];
	entities: DigestEntity[];
	events_today: DigestEvent[];
	events_tomorrow: DigestEvent[];
	/** The next timed event today, computed in code. Null when none remain. */
	next_event: NextEvent | null;
	forecast_daily: DigestForecast[];
	headlines: string[];
	/** Market and utility snapshots derived from entity attributes, not just raw states. */
	markets: DigestMarket[];
	sun: DigestSun;
	context: string;
}

/** A market or index snapshot with its change, from a yahoofinance entity's attributes. */
export interface DigestMarket {
	name: string;
	value: string;
	change: string | null;
	change_pct: string | null;
}

/** One card the model may place on the calm screen. */
export interface Card {
	/** hero, stat or line. hero is the giant word or number, at most one per board. */
	role: 'hero' | 'stat' | 'line';
	/** The big text: a word or number for hero, value for stat. */
	head: string;
	/** The small line under it, or beside it. Empty allowed for hero. */
	sub: string;
	/** Stat label, when role is stat. */
	label: string;
}

/** The model's answer, after validation. */
export interface Composition {
	/** Cards in display order; at most one hero. */
	cards: Card[];
	/** One short line under the cards, may be empty. */
	footer: string;
	/**
	 * How full the wall should be: "full" uses the whole height (huge hero, tall stats),
	 * "roomy" leaves air around the hero, "tight" packs everything small. Default "roomy".
	 */
	fill: 'full' | 'roomy' | 'tight';
}

/** What the board holds right now. */
export interface HeldComposition {
	composition: Composition;
	at: string;
	model: string;
}

export interface ModelStatus {
	state: 'off' | 'waiting' | 'live' | 'error';
	/** Set when state is error. Never contains the key. */
	error: string | null;
	/** ISO time of the last successful composition. */
	at: string | null;
	model: string;
}

// --------------------------------------------------------------------------- scrubbing

// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g;
const URL_RE = /\b(?:https?:\/\/|www\.)\S+/gi;

/** The process secrets: HA token and the LLM key. Never in a text sent out or shown. */
function secrets(): string[] {
	const out: string[] = [];
	for (const name of ['SUPERVISOR_TOKEN', 'HASSIO_TOKEN', 'APP_TOKEN', 'HA_LL_ACCESS_TOKEN']) {
		const v = process.env[name];
		if (v) out.push(v);
	}
	const key = getConfig().llm?.apiKey;
	if (key) out.push(key);
	return out.filter((s) => s.length >= 4);
}

/** `msg` with every secret replaced by `***`, so no log line can carry one. */
export function scrub(msg: string, extra: readonly string[] = []): string {
	let t = msg;
	for (const s of [...secrets(), ...extra]) t = t.split(s).join('***');
	return t;
}

/** Anything that cannot sit in an HTTP header value. */
export const BAD_KEY = /[\u0000-\u001f\u007f-\uffff]/;

/** A display text made safe: one line, no URL, no control characters, no secrets, capped. */
export function cleanText(raw: unknown, max = 80): string {
	if (typeof raw !== 'string') return '';
	let t = raw.replace(CONTROL, ' ').replace(URL_RE, ' ');
	for (const s of secrets()) t = t.split(s).join('');
	t = t.replace(/\s+/g, ' ').trim();
	return Array.from(t).slice(0, max).join('').trim();
}

// --------------------------------------------------------------------------- digest

const MAX_HEADLINES = 6;
const MAX_EVENTS = 8;
const MAX_FORECAST = 4;

function numOf(v: unknown): number | null {
	if (typeof v === 'number' && Number.isFinite(v)) return v;
	if (typeof v === 'string' && v.trim() !== '') {
		const n = Number(v);
		return Number.isFinite(n) ? n : null;
	}
	return null;
}

function entRow(id: string, s: HaState): DigestEntity {
	const a = (s.attributes ?? {}) as Record<string, unknown>;
	return {
		id,
		name: String(a.friendly_name ?? id),
		state: String(s.state),
		unit: typeof a.unit_of_measurement === 'string' ? a.unit_of_measurement : '',
		changed: String(s.last_changed ?? s.last_updated ?? '')
	};
}

function eventRow(cal: string, e: CalEvent): DigestEvent {
	const t = nowMs();
	return {
		calendar: cal,
		summary: e.summary,
		start: e.startISO,
		allDay: e.allDay,
		at: e.allDay ? e.startISO.slice(0, 10) : fmtClock(e.start),
		upcoming: e.start.getTime() > t
	};
}

/** The next timed event today, or null. Computed here, never by the model. */
function nextEventToday(): NextEvent | null {
	const next = timedEvents(getCalToday()).find((e) => e.start.getTime() > nowMs());
	if (!next) return null;
	return { summary: next.summary, at: fmtClock(next.start), iso: next.startISO };
}

/** Sun times and the day flag: light mode from 15 min after sunrise to 15 min before sunset. */
function sunBlock(): DigestSun {
	const sun = ent(getConfig().entities.sun);
	const a = (sun?.attributes ?? {}) as Record<string, unknown>;
	const parse = (v: unknown): Date | null => {
		const d = new Date(v as string);
		return Number.isFinite(d.getTime()) ? d : null;
	};
	const rise = parse(a.next_rising);
	const set = parse(a.next_setting);
	const t = nowMs();
	const WINDOW = 15 * 60_000;
	// next_rising is tomorrow's when the sun is already up: today's is then next_rising minus a day.
	const riseToday = rise !== null && set !== null && rise.getTime() > set.getTime() ? new Date(rise.getTime() - 86_400_000) : rise;
	const light_window =
		riseToday !== null &&
		set !== null &&
		t >= riseToday.getTime() + WINDOW &&
		t <= set.getTime() - WINDOW;
	return {
		sunrise: riseToday ? fmtClock(riseToday) : null,
		sunset: set ? fmtClock(set) : null,
		light_window
	};
}

/** Market snapshots from yahoofinance entity attributes. */
function marketList(states: HaStates, ids: readonly string[]): DigestMarket[] {
	const out: DigestMarket[] = [];
	for (const id of ids) {
		if (!id.includes('yahoofinance')) continue;
		const e = states[id];
		if (!e || e.state === 'unavailable') continue;
		const a = (e.attributes ?? {}) as Record<string, unknown>;
		const name = String(a.friendly_name ?? id).replace(/^YahooFinance\s*/i, '');
		const chg = numOf(a.regularMarketChange);
		const chgPct = numOf(a.regularMarketChangePercent);
		out.push({
			name,
			value: String(e.state),
			change: chg === null ? null : `${chg >= 0 ? '+' : ''}${chg.toFixed(2)}`,
			change_pct: chgPct === null ? null : `${chgPct >= 0 ? '+' : ''}${chgPct.toFixed(2)}%`
		});
	}
	return out;
}

function forecastRow(f: Record<string, unknown>): DigestForecast {
	const dt = String(f.datetime ?? '');
	return {
		date: dt.slice(0, 10),
		condition: cleanText(f.condition, 40),
		high: numOf(f.temperature),
		low: numOf(f.templow),
		rain_pct: numOf(f.precipitation_probability)
	};
}

function headlineList(states: HaStates, ids: readonly string[]): string[] {
	const out: string[] = [];
	const seen = new Set<string>();
	for (const id of ids) {
		const e = states[id];
		if (!e || e.state === 'unavailable') continue;
		const a = (e.attributes ?? {}) as Record<string, unknown>;
		const titles: unknown[] = [];
		if (typeof a.title === 'string') titles.push(a.title);
		if (Array.isArray(a.titles)) titles.push(...a.titles);
		for (const t of titles) {
			const clean = cleanText(t, 140);
			if (clean === '') continue;
			const key = clean.toLowerCase();
			if (seen.has(key)) continue;
			seen.add(key);
			out.push(clean);
			if (out.length >= MAX_HEADLINES) return out;
		}
	}
	return out;
}

/** The ids the digest covers: the configured list, else every tracked entity. */
export function digestIds(): string[] {
	const llm = getConfig().llm;
	const configured = llm?.entities ?? [];
	if (configured.length) return [...new Set(configured)];
	return [...new Set(trackedIds())];
}

/** Build the digest from current state. News feed entities are the event.* ids in the list. */
export function buildDigest(safetyLines: readonly string[]): Digest {
	const states = getStates();
	const ids = digestIds();
	const entities = ids
		.map((id) => (states[id] ? entRow(id, states[id]) : null))
		.filter((x): x is DigestEntity => x !== null);
	const cal = getConfig().entities.familyCalendar ?? '';
	const events_today = getCalToday().slice(0, MAX_EVENTS).map((e) => eventRow(cal, e));
	const events_tomorrow = getCalTomorrow().slice(0, MAX_EVENTS).map((e) => eventRow(cal, e));
	const forecast_daily = getDaily().slice(0, MAX_FORECAST).map((f) => forecastRow(f as Record<string, unknown>));
	const newsIds = ids.filter((id) => id.startsWith('event.'));
	const m = getHaMeta();
	const L = getLang();
	return {
		at: now().toISOString(),
		zone: getTz(),
		locale: getLocale(),
		language: L.locale,
		hour12: getHour12(),
		ha_ok: !getHaLink().offline,
		safety: [...safetyLines],
		entities,
		events_today,
		events_tomorrow,
		next_event: nextEventToday(),
		forecast_daily,
		headlines: headlineList(states, newsIds),
		markets: marketList(states, ids),
		sun: sunBlock(),
		context: getConfig().llm?.context?.trim() ?? ''
	};
}

// --------------------------------------------------------------------------- prompt

export const SYSTEM_PROMPT = `You compose a wall board in a kitchen, read from across the room. When digest.sun.light_window is true the screen is light mode: the client paints a paper-white background with very dark text, so your words must suit that. Otherwise it is dark mode.

You get one JSON digest: the time, the zone, the safety lines already handled in code (never repeat them), the household's entities with friendly names and live values, today's and tomorrow's calendar events (each with at and upcoming), next_event (the next timed event today, already computed; use it as "Next at 10:30: Stacey's yoga", never as "now"), the daily forecast, the latest headlines, and market snapshots with their changes.

Answer with JSON only. No other text, no code fence. Exactly this shape:
{"cards": [{"role": "hero", "head": "...", "sub": "...", "label": ""}, ...], "footer": "...", "fill": "roomy"}

- "fill" chooses how much of the wall to use: "full" when the hero should dominate the whole height, "roomy" to leave air around it, "tight" when there is a lot to show and it should pack smaller. The client sizes type from it. Pick "full" for one big thing, "roomy" for a hero plus a few stats, "tight" only when nothing else fits.

Rules:
- At most one card has role "hero". Its head is one word or one number, at most 12 characters, as large as possible: a temperature like 34F, a word like SNOW, a time like 10:30. Never a sentence. An event's time can be a hero.
- Other cards are role "stat" (head is a short value at most 20 characters, label is one or two words) or role "line" (head is a short phrase at most 40 characters, like "Next 4:00 Film screening"). The validator cuts heads at those lengths, so keep them short: never a full sentence in a stat or line head.
- 1 to 5 cards total. Prefer 1 hero plus 2 to 4 stats. Fewer is better. The display is a fixed 1280 by 657 CSS pixels on the tablet: anything longer than the caps overflows the wall.
- Everything on screen is large: the smallest text is the size of a big temperature. Use the space. Do not produce tiny labels.
- footer is at most 60 characters, one line, plain words. Empty string when nothing is worth saying.
- No links, no emoji, no dashes, no entity ids, no URLs. Use a comma or a colon.
- Write in the language named by digest.language when it is not empty.
- Pick what matters right now from the digest: the next event, the weather, the house, and one headline or one market move when they are notable. Ignore what does not. Do not list everything.
- Never call an upcoming event "now". Past events are not upcoming; digest events carry upcoming flags.
- Never mention the safety lines: they already own the screen when active.`;

export interface ChatMessage {
	role: 'system' | 'user';
	content: string;
}

export function buildMessages(digest: Digest): ChatMessage[] {
	return [
		{ role: 'system', content: SYSTEM_PROMPT },
		{ role: 'user', content: JSON.stringify(digest) }
	];
}

// --------------------------------------------------------------------------- model call

export interface ModelSettings {
	url: string;
	key: string;
	model: string;
	timeoutMs: number;
}

/** The request body, exactly as sent. Exported so tests can see what leaves the process. */
export function requestBody(model: string, messages: readonly ChatMessage[]): string {
	return JSON.stringify({ model, stream: false, messages, options: { temperature: 0.2 } });
}

function timedOut(err: unknown): boolean {
	const name = (err as Error | undefined)?.name;
	return name === 'TimeoutError' || name === 'AbortError';
}

/**
 * One POST to the chat endpoint. Rejects with a scrubbed single-line error.
 * The key goes in one Authorization header and nowhere else.
 */
export async function chat(
	s: ModelSettings,
	messages: readonly ChatMessage[],
	doFetch: typeof fetch = fetch
): Promise<string> {
	const headers: Record<string, string> = { 'Content-Type': 'application/json' };
	if (s.key) headers.Authorization = `Bearer ${s.key}`;
	let res: Response;
	try {
		res = await doFetch(s.url, {
			method: 'POST',
			headers,
			body: requestBody(s.model, messages),
			signal: AbortSignal.timeout(s.timeoutMs)
		});
	} catch (err) {
		if (timedOut(err)) throw new Error(`model request timed out after ${Math.round(s.timeoutMs / 1000)} s`);
		throw new Error(`model request failed: ${scrub(err instanceof Error ? err.message : String(err), [s.key])}`);
	}
	const text = await res.text();
	if (!res.ok) {
		const piece = scrub(text, [s.key]).replace(/\s+/g, ' ').trim().slice(0, 200);
		throw new Error(`model answered ${res.status}${piece ? `: ${piece}` : ''}`);
	}
	let body: unknown;
	try {
		body = JSON.parse(text);
	} catch {
		throw new Error('model answer is not JSON');
	}
	const content = (body as { message?: { content?: unknown } } | null)?.message?.content;
	if (typeof content !== 'string') throw new Error('model answer has no message.content');
	return content;
}

// --------------------------------------------------------------------------- validation

const ROLES = new Set(['hero', 'stat', 'line']);

/** Pull the first JSON object out of the answer, or null. */
export function extractJson(content: string): unknown | null {
	const start = content.indexOf('{');
	const end = content.lastIndexOf('}');
	if (start < 0 || end <= start) return null;
	try {
		return JSON.parse(content.slice(start, end + 1));
	} catch {
		return null;
	}
}

const HEAD_MAX: Record<string, number> = { hero: 12, stat: 20, line: 40 };

/**
 * Validate the model's answer into a Composition. Rejects anything unsafe or
 * misshapen: more than one hero, empty heads, overlong text, unknown roles,
 * extra keys ignored. Returns null when invalid.
 */
/** A bare time is meaningless on a wall: a stat or line head that is only a clock needs its sub or label. */
const BARE_TIME = /^(?:\d{1,2}:\d{2}\s*(?:[ap]m)?|\d{1,2}\s*[ap]m)$/i;

export function validateComposition(raw: unknown): Composition | null {
	if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
	const r = raw as Record<string, unknown>;
	if (!Array.isArray(r.cards)) return null;
	const cards: Card[] = [];
	let heroes = 0;
	for (const c of r.cards) {
		if (!c || typeof c !== 'object') return null;
		const role = (c as Record<string, unknown>).role;
		if (typeof role !== 'string' || !ROLES.has(role)) return null;
		if (role === 'hero') heroes += 1;
		const head = cleanText((c as Record<string, unknown>).head, HEAD_MAX[role]);
		const sub = cleanText((c as Record<string, unknown>).sub, 60);
		const label = cleanText((c as Record<string, unknown>).label, 24);
		if (head === '') return null;
		if (role === 'stat' && label === '') return null;
		// "4:00" alone means nothing: a time head must carry what it is for.
		if (role !== 'hero' && BARE_TIME.test(head) && sub === '' && label === '') return null;
		cards.push({ role: role as Card['role'], head, sub, label });
	}
	if (heroes > 1) return null;
	if (cards.length < 1 || cards.length > 5) return null;
	const footer = cleanText(r.footer, 60);
	const fillRaw = (r as Record<string, unknown>).fill;
	const fill: Composition['fill'] =
		fillRaw === 'full' || fillRaw === 'tight' ? fillRaw : 'roomy';
	return { cards, footer, fill };
}

// --------------------------------------------------------------------------- the loop

export interface RunResult {
	ok: boolean;
	composition: Composition | null;
	/** Error text when !ok, already scrubbed. */
	error: string | null;
	at: string;
	model: string;
}

/** The held composition and status, readable by the viewmodel. */
let held: HeldComposition | null = null;
let status: ModelStatus = { state: 'off', error: null, at: null, model: '' };

export function getHeld(): HeldComposition | null {
	return held;
}

export function getModelStatus(): ModelStatus {
	return { ...status };
}

/** Forget the held composition and status (tests). */
export function resetModel(): void {
	held = null;
	status = { state: 'off', error: null, at: null, model: '' };
}

/** True when the config asks the model to run: a URL and a model name. */
export function modelEnabled(c: ReturnType<typeof getConfig> = getConfig()): boolean {
	const l = c.llm;
	return Boolean(l && l.url !== '' && l.model !== '');
}

function llmSettings(c: ReturnType<typeof getConfig> = getConfig()): ModelSettings {
	const l = c.llm!;
	return { url: l.url, key: l.apiKey, model: l.model, timeoutMs: l.timeoutS * 1000 };
}

/**
 * One run: build the digest, ask the model, validate, hold. Never throws;
 * every failure becomes a status line with a scrubbed error.
 */
export async function runOnce(
	safetyLines: readonly string[],
	call: typeof chat = chat,
	c: ReturnType<typeof getConfig> = getConfig()
): Promise<RunResult> {
	const at = now().toISOString();
	if (!modelEnabled(c)) {
		status = { state: 'off', error: null, at: status.at, model: c.llm?.model ?? '' };
		return { ok: false, composition: null, error: 'model not configured', at, model: status.model };
	}
	status = { state: 'waiting', error: null, at: status.at, model: c.llm!.model };
	try {
		const digest = buildDigest(safetyLines);
		const content = await call(llmSettings(c), buildMessages(digest));
		const json = extractJson(content);
		const composition = json ? validateComposition(json) : null;
		if (!composition) {
			throw new Error('answer did not validate as a composition');
		}
		held = { composition, at, model: c.llm!.model };
		status = { state: 'live', error: null, at, model: c.llm!.model };
		return { ok: true, composition, error: null, at, model: c.llm!.model };
	} catch (err) {
		const error = scrub(err instanceof Error ? err.message : String(err));
		status = { state: 'error', error, at: status.at, model: c.llm!.model };
		return { ok: false, composition: null, error, at, model: c.llm!.model };
	}
}

// --------------------------------------------------------------------------- timer

type Handle = ReturnType<typeof setInterval>;

interface Loop {
	started: boolean;
	timer: Handle | null;
	firstTimer: ReturnType<typeof setTimeout> | null;
	inFlight: boolean;
	/** The run, replaced in tests. */
	run: () => Promise<RunResult>;
}

const loop: Loop = { started: false, timer: null, firstTimer: null, inFlight: false, run: () => runOnce(currentSafety()) };

/** The safety lines the tiers computed most recently, for the next run's digest. */
let lastSafety: string[] = [];
export function setSafetyLines(lines: readonly string[]): void {
	lastSafety = [...lines];
}
function currentSafety(): string[] {
	return lastSafety;
}

/**
 * Start the recomposition timer: first run after `firstMs`, then every
 * `intervalMin` minutes. A run that outlasts its interval is never joined by
 * a second one. The timer never keeps the process alive.
 */
export function startModelLoop(firstMs = 5000, run: () => Promise<RunResult> = () => runOnce(lastSafety)): boolean {
	stopModelLoop();
	if (!modelEnabled()) return false;
	loop.run = run;
	const interval = (getConfig().llm?.intervalMin ?? 15) * 60_000;
	const tick = async () => {
		if (loop.inFlight) return;
		loop.inFlight = true;
		try {
			await loop.run();
		} finally {
			loop.inFlight = false;
		}
	};
	loop.timer = setInterval(() => void tick(), interval);
	(loop.timer as unknown as { unref?: () => void }).unref?.();
	loop.started = true;
	const first = setTimeout(() => void tick(), firstMs);
	(first as unknown as { unref?: () => void }).unref?.();
	loop.firstTimer = first;
	return true;
}

export function stopModelLoop(): void {
	if (loop.timer) clearInterval(loop.timer);
	if (loop.firstTimer) clearTimeout(loop.firstTimer);
	loop.timer = null;
	loop.firstTimer = null;
	loop.started = false;
}

/** Test seam: poll the NWS alert entity's attribute for active alerts into safety lines. */
export function safetyFromState(): string[] {
	const link = getHaLink();
	const out: string[] = [];
	if (link.offline) out.push('Home Assistant is not answering');
	const alerts = getNwsAlerts();
	for (const a of alerts) if (a.event) out.push(`Weather alert: ${a.event}`);
	const C = getConfig().entities;
	for (const id of C.leakSensors) {
		if (ent(id)?.state === 'on') out.push(`Water leak: ${ent(id)?.attributes?.friendly_name ?? id}`);
	}
	for (const id of C.smokeSensors) {
		if (ent(id)?.state === 'on') out.push(`Smoke: ${ent(id)?.attributes?.friendly_name ?? id}`);
	}
	for (const id of C.coSensors) {
		if (ent(id)?.state === 'on') out.push(`Carbon monoxide: ${ent(id)?.attributes?.friendly_name ?? id}`);
	}
	return out;
}

/** Kept for tests: the hash of a digest, stable for equal digests. */
export function digestHash(d: Digest): string {
	return createHash('sha256').update(JSON.stringify(d)).digest('hex').slice(0, 12);
}
