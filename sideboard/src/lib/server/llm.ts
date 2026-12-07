/**
 * New in v3: the digest and the model loop that drive the LLM-first board.
 *
 * Every `llm.intervalMin` minutes the board builds a clean, pre-filtered digest
 * of the configured entities (plus calendars, forecasts, news headlines, and
 * live-only markets), asks the model to compose the calm screen, validates the
 * answer against strict slot budgets in code, and holds it until the next good
 * answer. Safety is never the model's call: Emergency and Act now tiers are
 * computed in code (tiers/index.ts) and preempt whatever the model composed.
 */

import { createHash } from 'node:crypto';
import { now, nowMs } from '#lib/server/clock.ts';
import { getConfig } from '#lib/server/config.ts';
import { timedEvents } from '#lib/server/derive.ts';
import { getHour12, getLocale, getLang } from '#lib/server/i18n.ts';
import {
	ent,
	getCalToday,
	getCalTomorrow,
	getDaily,
	getHaLink,
	getNwsAlerts,
	getStates,
	getTz,
	trackedIds,
	type CalEvent
} from '#lib/server/state.ts';
import { localISODate, fmtClock } from '#lib/server/time.ts';
import type { HaState, HaStates, LlmComposition, LlmFocus, LlmHero, LlmStat } from '#lib/types.ts';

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

/** The next timed event today, computed in code so the model cannot mislabel it or miscalculate duration. */
export interface NextEvent {
	summary: string;
	at: string | null;
	iso: string;
	in_minutes: number;
	in_text: string;
}

/** One forecast day. */
export interface DigestForecast {
	date: string;
	condition: string;
	high: number | null;
	low: number | null;
	rain_pct: number | null;
}

/** Sun times and daytime light-mode flag (sunrise+15 min through sunset-15 min). */
export interface DigestSun {
	sunrise: string | null;
	sunset: string | null;
	/** True when now is between 15 min after sunrise and 15 min before sunset. */
	light_window: boolean;
}

/** A market or index snapshot with its change, included ONLY when trading today / open. */
export interface DigestMarket {
	name: string;
	value: string;
	change: string | null;
	change_pct: string | null;
	state: string;
}

/** The whole digest, as sent. */
export interface Digest {
	at: string;
	zone: string;
	day_of_week: string;
	local_date: string;
	local_time: string;
	is_weekend: boolean;
	is_workday: boolean;
	locale: string;
	language: string;
	hour12: boolean;
	ha_ok: boolean;
	safety: string[];
	doors_open: string[];
	entities: DigestEntity[];
	events_today: DigestEvent[];
	events_tomorrow: DigestEvent[];
	/** The next timed event today, computed in code. Null when none remain. */
	next_event: NextEvent | null;
	forecast_daily: DigestForecast[];
	headlines: string[];
	/** True when US markets are currently open or reported a regular session today. */
	markets_open: boolean;
	/** Live/today market snapshots only. Empty on weekends, holidays, and before market open. */
	markets: DigestMarket[];
	sun: DigestSun;
	context: string;
}

export type HeroBlock = LlmHero;
export type FocusBlock = LlmFocus;
export type StatItem = LlmStat;
export type Composition = LlmComposition;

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
const ENTITY_ID_RE = /\b(?:sensor|binary_sensor|weather|cover|calendar|event|switch|light|climate)\.[a-z0-9_]+\b/gi;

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

/** A display text made safe: one line, no URL, no entity ids, no control characters, no secrets, capped. */
export function cleanText(raw: unknown, max = 80): string {
	if (typeof raw !== 'string') return '';
	let t = raw.replace(CONTROL, ' ').replace(URL_RE, ' ').replace(ENTITY_ID_RE, ' ');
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

/** Round noisy sensor floats (48.00000076 -> "48", 1.4054 -> "1.4", 0.111 -> "0.11"). */
function formatState(raw: string, unit: string): string {
	const n = numOf(raw);
	if (n === null) return raw;
	if (unit === '°F' || unit === '°C' || unit === '%' || unit === 'min' || unit === 'W' || unit === 'dB' || unit === 'mi' || unit === '/100') {
		return String(Math.round(n));
	}
	if (Math.abs(n) >= 100) return String(Math.round(n));
	if (Math.abs(n) >= 10) return Number(n.toFixed(1)).toString();
	return Number(n.toFixed(2)).toString();
}

function localWeekday(d: Date, tz: string): string {
	try {
		return new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'long' }).format(d);
	} catch {
		return new Intl.DateTimeFormat('en-US', { weekday: 'long' }).format(d);
	}
}

function entRow(id: string, s: HaState): DigestEntity {
	const a = (s.attributes ?? {}) as Record<string, unknown>;
	const unit = typeof a.unit_of_measurement === 'string' ? a.unit_of_measurement : '';
	let state = formatState(String(s.state), unit);
	// Weather entities carry their current temperature in attributes, not state.
	if (id.startsWith('weather.')) {
		const temp = numOf(a.temperature);
		const hum = numOf(a.humidity);
		const parts = [state];
		if (temp !== null) parts.push(`${Math.round(temp)}°`);
		if (hum !== null) parts.push(`${Math.round(hum)}% humidity`);
		state = parts.join(', ');
	}
	return {
		id,
		name: String(a.friendly_name ?? id),
		state,
		unit,
		changed: String(s.last_changed ?? s.last_updated ?? '')
	};
}

/**
 * Deterministic filter for `digest.entities`: keep only live, relevant,
 * non-redundant signals so the model does not waste wall space on closed
 * doors, idle laundry, Sunday work commutes, water-pipe temperatures, or
 * raw calendar/event/market entities that have dedicated digest fields.
 */
function keepEntity(id: string, s: HaState, isWorkday: boolean): boolean {
	const st = String(s.state ?? '').toLowerCase();
	if (st === 'unknown' || st === 'unavailable' || st === '') return false;

	// Dedicated top-level digest sections own these.
	if (id.startsWith('calendar.') || id.startsWith('event.')) return false;
	if (id.includes('yahoofinance')) return false;
	if (id === 'sensor.sun_next_rising' || id === 'sensor.sun_next_setting') return false;
	if (id === 'binary_sensor.workday_sensor') return false;

	// Doors & garage are summarized in `doors_open` when open; closed is noise.
	if (id.endsWith('_contact') || id.startsWith('cover.')) return false;

	// Safety / problem / motion binary sensors are noise when off (safety tiers handle active alarms).
	if (id.startsWith('binary_sensor.') && st === 'off') return false;

	// Idle laundry appliances are noise; include only when active/running/done.
	if ((id.includes('dryer') || id.includes('washer')) && (st === 'power_off' || st === 'off' || st === 'standby')) {
		return false;
	}

	// Office commute sensor only matters on workdays.
	if (!isWorkday && id === 'sensor.waze_zeppelin_station') return false;

	// Water pipe temperature is easily mistaken for an indoor room temp.
	if (id.includes('water_meter') && id.includes('temperature')) return false;

	// Guard against uint32 negative-wrap glitches on smart electric meters (e.g. 42,934,366 W).
	if (id.includes('electric_meter_power')) {
		const n = numOf(s.state);
		if (n !== null && (n < -50_000 || n > 100_000)) return false;
	}

	return true;
}

function openDoorsList(states: HaStates, ids: readonly string[]): string[] {
	const out: string[] = [];
	for (const id of ids) {
		const e = states[id];
		if (!e) continue;
		const st = String(e.state ?? '').toLowerCase();
		if (id.startsWith('cover.') && (st === 'open' || st === 'opening')) {
			out.push(String((e.attributes as Record<string, unknown> | undefined)?.friendly_name ?? id));
		} else if (id.endsWith('_contact') && st === 'on') {
			out.push(String((e.attributes as Record<string, unknown> | undefined)?.friendly_name ?? id));
		}
	}
	return out;
}

function localClock(d: Date, tz: string, hour12: boolean): string {
	try {
		return new Intl.DateTimeFormat('en-US', {
			timeZone: tz,
			hour: 'numeric',
			minute: '2-digit',
			hour12
		}).format(d);
	} catch {
		return fmtClock(d);
	}
}

function fmtDuration(mins: number): string {
	const m = Math.max(0, Math.round(mins));
	if (m < 60) return `in ${m} min`;
	const h = Math.floor(m / 60);
	const rem = m % 60;
	if (rem < 10) return h === 1 ? 'in 1 hour' : `in ${h} hours`;
	return `in ${h}h ${rem}m`;
}

function eventRow(cal: string, e: CalEvent, tz: string, hour12: boolean): DigestEvent {
	const t = nowMs();
	return {
		calendar: e.calendar ?? cal,
		summary: e.summary,
		start: e.startISO,
		allDay: e.allDay,
		at: e.allDay ? e.startISO.slice(0, 10) : localClock(e.start, tz, hour12),
		upcoming: e.start.getTime() > t
	};
}

/** The next timed event today, or null. Computed here, never by the model. */
function nextEventToday(tz: string, hour12: boolean): NextEvent | null {
	const t = nowMs();
	const next = timedEvents(getCalToday()).find((e) => e.start.getTime() > t);
	if (!next) return null;
	const inMinutes = Math.max(1, Math.round((next.start.getTime() - t) / 60_000));
	return {
		summary: next.summary,
		at: localClock(next.start, tz, hour12),
		iso: next.startISO,
		in_minutes: inMinutes,
		in_text: fmtDuration(inMinutes)
	};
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
	const riseToday =
		rise !== null && set !== null && rise.getTime() > set.getTime()
			? new Date(rise.getTime() - 86_400_000)
			: rise;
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

/**
 * Market snapshots from yahoofinance attributes.
 * Deterministically excluded on weekends, holidays, and whenever the last
 * regular market tick is not from today (unless currently open/pre/post).
 */
function marketList(
	states: HaStates,
	ids: readonly string[],
	isWeekend: boolean,
	todayDate: string,
	tz: string
): { open: boolean; markets: DigestMarket[] } {
	if (isWeekend) return { open: false, markets: [] };
	const out: DigestMarket[] = [];
	let anyOpen = false;
	for (const id of ids) {
		if (!id.includes('yahoofinance')) continue;
		const e = states[id];
		if (!e || e.state === 'unavailable' || e.state === 'unknown') continue;
		const a = (e.attributes ?? {}) as Record<string, unknown>;
		const mState = typeof a.marketState === 'string' ? a.marketState.toUpperCase() : '';
		const mTimeRaw = typeof a.regularMarketTime === 'string' ? a.regularMarketTime : '';
		const mTime = mTimeRaw ? new Date(mTimeRaw) : null;
		const tickDate = mTime && Number.isFinite(mTime.getTime()) ? localISODate(mTime) : null;

		const liveSession = mState === 'REGULAR' || mState === 'PRE' || mState === 'POST';
		const tradedToday = tickDate === todayDate;
		// When market metadata is present, require either a live session or a trade from today.
		if ((mState !== '' || tickDate !== null) && !liveSession && !tradedToday) continue;

		if (mState === 'REGULAR') anyOpen = true;
		const name = String(a.friendly_name ?? id).replace(/^YahooFinance\s*/i, '');
		const chg = numOf(a.regularMarketChange);
		const chgPct = numOf(a.regularMarketChangePercent);
		out.push({
			name,
			value: String(e.state),
			change: chg === null ? null : `${chg >= 0 ? '+' : ''}${chg.toFixed(2)}`,
			change_pct: chgPct === null ? null : `${chgPct >= 0 ? '+' : ''}${chgPct.toFixed(2)}%`,
			state: mState || 'OPEN'
		});
	}
	return { open: anyOpen || out.length > 0, markets: out };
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
	const current = now();
	const tz = getTz();
	const dayOfWeek = localWeekday(current, tz);
	const localDate = localISODate(current);
	const isWeekend = dayOfWeek === 'Saturday' || dayOfWeek === 'Sunday';
	const workdayState = states['binary_sensor.workday_sensor']?.state;
	const isWorkday = workdayState === 'on' ? true : workdayState === 'off' ? false : !isWeekend;

	const entities = ids
		.map((id) => (states[id] && keepEntity(id, states[id], isWorkday) ? entRow(id, states[id]) : null))
		.filter((x): x is DigestEntity => x !== null);
	const cal = getConfig().entities.familyCalendar ?? '';
	const hour12 = getHour12();
	const events_today = getCalToday().slice(0, MAX_EVENTS).map((e) => eventRow(cal, e, tz, hour12));
	const events_tomorrow = getCalTomorrow().slice(0, MAX_EVENTS).map((e) => eventRow(cal, e, tz, hour12));
	const forecast_daily = getDaily().slice(0, MAX_FORECAST).map((f) => forecastRow(f as Record<string, unknown>));
	const newsIds = ids.filter((id) => id.startsWith('event.'));
	const mkt = marketList(states, ids, isWeekend, localDate, tz);
	const L = getLang();
	return {
		at: current.toISOString(),
		zone: tz,
		day_of_week: dayOfWeek,
		local_date: localDate,
		local_time: localClock(current, tz, hour12),
		is_weekend: isWeekend,
		is_workday: isWorkday,
		locale: getLocale(),
		language: L.locale,
		hour12,
		ha_ok: !getHaLink().offline,
		safety: [...safetyLines],
		doors_open: openDoorsList(states, ids),
		entities,
		events_today,
		events_tomorrow,
		next_event: nextEventToday(tz, hour12),
		forecast_daily,
		headlines: headlineList(states, newsIds),
		markets_open: mkt.open,
		markets: mkt.markets,
		sun: sunBlock(),
		context: getConfig().llm?.context?.trim() ?? ''
	};
}

// --------------------------------------------------------------------------- prompt

export const SYSTEM_PROMPT = `You compose a fixed widescreen kitchen wall board read from 15 feet away.
Light/dark theme is automatic (digest.sun.light_window = daytime paper white, else dark). Never describe colors.

You receive one JSON digest with local day_of_week, local_time, is_weekend, is_workday, doors_open, pre-filtered live entities, today/tomorrow calendar events, next_event (already computed in code), daily forecast, headlines, sun times, and markets (ONLY populated when US markets are open or traded today).

Return JSON ONLY (no prose, no code fences) with this exact shape:
{
  "hero":  { "label": "Outside", "value": "48°", "sub": "Sunny, high 48° today" },
  "focus": { "label": "Next up", "head": "4:00 PM Film screening", "sub": "Johnathan's screening" },
  "stats": [
    { "label": "Kitchen", "value": "63°", "note": "17% dry air" },
    { "label": "Copper Mtn", "value": "67 min", "note": "Drive time" },
    { "label": "Tomorrow", "value": "57° / 30°", "note": "Partly cloudy" }
  ],
  "footer": "Sunset 4:42 PM · Air quality 31 good"
}

Layout & character limits (hard-enforced by the validator for a fixed 1280x657 tablet):
- hero (required):
  - label (required, max 18 chars): ALWAYS name what the value is (e.g. "Outside", "Next up", "Weather"). Never leave a number unexplained.
  - value (required, max 10 chars): one big number or word, e.g. "48°", "SNOW", "4:00 PM". Use ° for temperatures, not F.
  - sub (max 44 chars): short plain context under the value.
- focus (optional, null for solo-hero mode):
  - Use focus whenever there is a second important thing (next_event, an open door, a running appliance, or a big headline) so the right half of the wall is well balanced.
  - label (required, max 18 chars): e.g. "Next up", "Headlines", "House", "Tomorrow".
  - head (required, max 34 chars): clear complete phrase, e.g. "4:00 PM Film screening". Never a bare time alone.
  - sub (max 56 chars): helpful detail or leave empty.
- stats (0 to 3 items max, one clean bottom row):
  - label (required, max 18 chars): MUST clearly name the place or subject ("Kitchen", "Cozy Cottage", "Copper Mtn", "Tomorrow", "Air quality", "Nasdaq"). A human across the room must know immediately what the number measures.
  - value (required, max 12 chars): ONE clean value only (never mash two metrics like "62F, 17%" into value; put the second detail in note).
  - note (max 24 chars): short plain context under the value, or empty.
- footer (max 64 chars, or ""): one quiet line (sunset, tomorrow preview, or one short headline).

Judgment rules:
- Use digest.next_event for the next upcoming event (and next_event.in_text if stating how soon it is; never do mental time arithmetic). Never call an upcoming event "now". Never treat past events (upcoming: false) as upcoming.
- If digest.markets is empty (weekends, holidays, market closed), do NOT mention stocks or markets.
- Always distinguish temperatures by location ("Outside" vs "Kitchen" vs "Cozy Cottage" vs "Tomorrow"). Never show a bare temperature without naming where it is.
- Never mention digest.safety items: safety tiers preempt the board automatically.
- No URLs, no emoji, no entity ids, no em dashes. Write in digest.language when set.`;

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

/** A bare time like "4:00" means nothing without context. */
const BARE_TIME = /^(?:\d{1,2}:\d{2}\s*(?:[ap]m)?|\d{1,2}\s*[ap]m)$/i;

/**
 * Validate the model's answer into a fixed-slot Composition.
 * Every hero, focus, and stat MUST carry an unambiguous label and fit the
 * fixed 1920x1200 grid caps. Returns null when invalid.
 */
export function validateComposition(raw: unknown): Composition | null {
	if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
	const r = raw as Record<string, unknown>;

	// hero (required)
	if (!r.hero || typeof r.hero !== 'object' || Array.isArray(r.hero)) return null;
	const hRaw = r.hero as Record<string, unknown>;
	const heroLabel = cleanText(hRaw.label, 18);
	const heroValue = cleanText(hRaw.value, 10);
	const heroSub = cleanText(hRaw.sub, 44);
	if (heroLabel === '' || heroValue === '') return null;
	if (BARE_TIME.test(heroValue) && heroSub === '') return null;
	const hero: HeroBlock = { label: heroLabel, value: heroValue, sub: heroSub };

	// focus (optional)
	let focus: FocusBlock | null = null;
	if (r.focus !== undefined && r.focus !== null) {
		if (typeof r.focus !== 'object' || Array.isArray(r.focus)) return null;
		const fRaw = r.focus as Record<string, unknown>;
		const fLabel = cleanText(fRaw.label, 18);
		const fHead = cleanText(fRaw.head, 34);
		const fSub = cleanText(fRaw.sub, 56);
		if (fLabel === '' || fHead === '') return null;
		if (BARE_TIME.test(fHead) && fSub === '') return null;
		focus = { label: fLabel, head: fHead, sub: fSub };
	}

	// stats (0 to 3 items; every stat MUST have a label and a value)
	const stats: StatItem[] = [];
	if (r.stats !== undefined && r.stats !== null) {
		if (!Array.isArray(r.stats) || r.stats.length > 3) return null;
		for (const item of r.stats) {
			if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
			const sRaw = item as Record<string, unknown>;
			const label = cleanText(sRaw.label, 18);
			const value = cleanText(sRaw.value, 12);
			const note = cleanText(sRaw.note, 24);
			if (label === '' || value === '') return null;
			stats.push({ label, value, note });
		}
	}

	const footer = cleanText(r.footer, 64);
	return { hero, focus, stats, footer };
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
