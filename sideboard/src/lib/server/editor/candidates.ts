/**
 * What the editor may choose from, built in code from what the server already holds. No model is
 * involved. Four kinds: weather, calendar, headline, house. Each candidate has a stable id, a kind
 * and a short plain sentence.
 *
 * Never a candidate: anything from the Emergency or Act now tiers (their lines go in the context
 * block, as lines not to repeat), an entity id, a token, a URL, coordinates or an address. Every
 * text passes `cleanText` last, which removes the ones a feed title or an event name could carry.
 */

import { createHash } from 'node:crypto';
import { now, nowMs } from '#lib/server/clock.ts';
import { editorSettings, getConfig } from '#lib/server/config.ts';
import {
	entNum,
	numeric,
	outdoorNow,
	outsideTemp,
	overnight,
	rainToday,
	timedEvents,
	tomorrowDaily
} from '#lib/server/derive.ts';
import { readHeadlines } from '#lib/server/editor/feeds.ts';
import { editorLang } from '#lib/server/editor/strings.ts';
import type { Candidate, CandidateKind, EditorContext } from '#lib/server/editor/types.ts';
import { replaceDashes } from '#lib/server/editor/validate.ts';
import { getHour12 } from '#lib/server/i18n.ts';
import {
	S,
	ent,
	getCalToday,
	getCalTomorrow,
	getHaMeta,
	getNwsAlerts,
	getStates,
	getTz,
	trackedIds,
	type CalEvent
} from '#lib/server/state.ts';
import { localISODate } from '#lib/server/time.ts';
import type { Tiers } from '#lib/types.ts';

/** Calendar events from today offered to the model. */
const MAX_TODAY_EVENTS = 3;
/** Longest candidate text, in characters. */
const MAX_TEXT = 200;

// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g;
const URL_RE = /\b(?:https?:\/\/|www\.)\S+/gi;
const COORDS_RE = /-?\d{1,3}\.\d{3,}\s*,\s*-?\d{1,3}\.\d{3,}/g;
/** Home Assistant entity ids by their domain: `sensor.kitchen_temperature`. */
const ENTITY_RE =
	/\b(?:sensor|binary_sensor|weather|calendar|event|cover|person|sun|todo|device_tracker|switch|light|input_[a-z]+|update|zone|group|automation|script|number|select|climate|lock|camera|media_player)\.[a-z0-9_]+\b/gi;

const hash = (s: string, n = 8): string => createHash('sha256').update(s).digest('hex').slice(0, n);

/** The secrets of the process: the Home Assistant token and the editor key. Never put in a text. */
function secrets(): string[] {
	const out: string[] = [];
	for (const name of ['SUPERVISOR_TOKEN', 'HASSIO_TOKEN', 'APP_TOKEN', 'HA_LL_ACCESS_TOKEN']) {
		const v = process.env[name];
		if (v) out.push(v);
	}
	const key = editorSettings().key;
	if (key) out.push(key);
	return out.filter((s) => s.length >= 4);
}

/**
 * A text made safe to send: one line, no URL, no coordinates, no entity id, no token, no dash,
 * at most `MAX_TEXT` characters.
 */
export function cleanText(raw: string, extra: readonly string[] = []): string {
	let t = raw.replace(CONTROL, ' ').replace(URL_RE, '').replace(COORDS_RE, '').replace(ENTITY_RE, '');
	for (const id of [...trackedIds(), ...secrets(), ...extra]) {
		if (id) t = t.split(id).join('');
	}
	t = replaceDashes(t.replace(/\u2192/g, ' to '));
	t = t.replace(/\s+/g, ' ').replace(/\s+([,.:;])/g, '$1').trim();
	return Array.from(t).slice(0, MAX_TEXT).join('').trim();
}

const unitOf = (id: string | null | undefined): string => {
	const u = (ent(id)?.attributes as Record<string, unknown> | undefined)?.unit_of_measurement;
	return typeof u === 'string' ? u.trim() : '';
};

/** A condition word in plain English: `partlycloudy` is `partly cloudy`. */
export function plainCondition(c: string | null | undefined): string {
	if (!c) return '';
	const known: Record<string, string> = {
		partlycloudy: 'partly cloudy',
		'clear-night': 'clear night',
		'lightning-rainy': 'thunderstorms with rain',
		lightning: 'thunderstorms',
		pouring: 'heavy rain',
		'snowy-rainy': 'sleet',
		'windy-variant': 'windy and cloudy',
		rainy: 'rain',
		snowy: 'snow'
	};
	return known[c] ?? c.replace(/[-_]/g, ' ');
}

/** `3:30 PM` in 12 hour mode, `15:30` in 24 hour mode, in the Home Assistant zone. */
function clockText(d: Date): string {
	const opts: Intl.DateTimeFormatOptions = { timeZone: getTz(), hour: 'numeric', minute: '2-digit' };
	if (getHour12()) opts.hour12 = true;
	else opts.hourCycle = 'h23';
	return new Intl.DateTimeFormat('en-US', opts).format(d);
}

const deg = (v: number): string => `${Math.round(v)}${getHaMeta().tempUnit}`;

const add = (out: Candidate[], id: string, kind: CandidateKind, text: string): void => {
	const t = cleanText(text);
	if (t !== '' && !out.some((c) => c.id === id)) out.push({ id, kind, text: t });
};

// ------------------------------------------------------------------------------------ weather

interface RawAlert {
	event: string;
	ends: string | null;
}

/** Every active alert the weather source has, not only the ones that earn an Act now line. */
function rawAlerts(): RawAlert[] {
	const id = getConfig().entities.nwsAlertEntity;
	const out: RawAlert[] = [];
	if (id) {
		const list = (ent(id)?.attributes as Record<string, unknown> | undefined)?.Alerts;
		if (!Array.isArray(list)) return out;
		for (const a of list) {
			if (!a || typeof a !== 'object') continue;
			const r = a as Record<string, unknown>;
			if ((r.Status ?? 'Actual') !== 'Actual' || typeof r.Event !== 'string' || !r.Event) continue;
			const ends = r.Ends || r.Expires;
			out.push({ event: r.Event, ends: typeof ends === 'string' && ends ? ends : null });
		}
		return out;
	}
	for (const a of getNwsAlerts()) if (a.event) out.push({ event: a.event, ends: a.ends ?? null });
	return out;
}

function weatherCandidates(tiers: Tiers, out: Candidate[]): void {
	const nowOut = outdoorNow();
	const temp = outsideTemp();
	const cond = plainCondition(nowOut.condition);
	if (cond !== '' || temp !== null) {
		const bits = [cond, temp !== null ? deg(temp) : ''].filter((x) => x !== '');
		add(out, 'weather:now', 'weather', `Right now outside: ${bits.join(', ')}.`);
	}

	const rain = rainToday();
	if (rain.prob >= 15) {
		const peak = rain.peak ? `, highest around ${rain.peak}` : '';
		add(out, 'weather:rain', 'weather', `Chance of rain today: ${rain.prob}%${peak}.`);
	}

	const night = overnight();
	if (night.main && night.main !== '\u2014') {
		add(out, 'weather:overnight', 'weather', `Tonight: ${night.main}.${night.sub ? ` ${night.sub}.` : ''}`);
	}

	const tom = tomorrowDaily();
	if (tom) {
		const lo = numeric(tom.templow);
		const hi = numeric(tom.temperature);
		const prob = numeric(tom.precipitation_probability) ?? 0;
		const bits: string[] = [];
		const tc = plainCondition(tom.condition);
		if (tc) bits.push(tc);
		if (lo !== null && hi !== null) bits.push(`${deg(lo)} to ${deg(hi)}`);
		else if (hi !== null) bits.push(`high ${deg(hi)}`);
		if (prob >= 20) bits.push(`${Math.round(prob)}% chance of rain`);
		if (bits.length) add(out, 'weather:tomorrow', 'weather', `Tomorrow: ${bits.join(', ')}.`);
	}

	// An alert that is already an Act now line is the board's to show, not a candidate.
	const shown = new Set(tiers.actNow.map((i) => i.id));
	for (const a of rawAlerts()) {
		if (shown.has(`nws:${a.event}:${a.ends ?? ''}`)) continue;
		let text = `Weather alert: ${a.event}`;
		const end = a.ends ? new Date(a.ends) : null;
		if (end && Number.isFinite(end.getTime())) text += ` until ${clockText(end)}`;
		add(out, `weather:alert:${hash(`${a.event}|${a.ends ?? ''}`)}`, 'weather', `${text}.`);
	}
}

// ---------------------------------------------------------------------------------- calendar

function calendarCandidates(out: Candidate[]): void {
	const t = nowMs();
	const today = getCalToday().filter((e) => e.allDay || e.start.getTime() > t);
	const line = (day: string, e: CalEvent): string =>
		e.allDay ? `${day}, all day: ${e.summary}` : `${day} at ${clockText(e.start)}: ${e.summary}`;
	const id = (day: string, e: CalEvent): string => `calendar:${day}:${hash(`${e.startISO}|${e.summary}`)}`;
	for (const e of today.slice(0, MAX_TODAY_EVENTS)) add(out, id('today', e), 'calendar', line('Today', e));
	const tomorrow = getCalTomorrow();
	const first = timedEvents(tomorrow)[0] ?? tomorrow[0];
	if (first) add(out, id('tomorrow', first), 'calendar', line('Tomorrow', first));
}

// ---------------------------------------------------------------------------------- headlines

function headlineCandidates(out: Candidate[]): void {
	for (const title of readHeadlines(editorSettings().feeds, getStates())) {
		add(out, `headline:${hash(title.toLowerCase())}`, 'headline', `Headline: ${title}`);
	}
}

// -------------------------------------------------------------------------------------- house

const withUnit = (v: number, unit: string): string => `${Math.round(v)}${unit ? ` ${unit}` : ''}`;

function houseCandidates(out: Candidate[]): void {
	const E = getConfig().entities;
	const tIn = entNum(E.indoorTemp);
	const hIn = entNum(E.indoorHumidity);
	const climate: string[] = [];
	if (tIn !== null) climate.push(`${deg(tIn)}`);
	if (hIn !== null) climate.push(`${Math.round(hIn)}% humidity`);
	if (climate.length) add(out, 'house:inside', 'house', `Inside the house: ${climate.join(', ')}.`);

	const aqOut = entNum(E.outdoorAqi);
	const aqIn = entNum(E.indoorAqi);
	const air: string[] = [];
	if (aqOut !== null) air.push(`outside ${Math.round(aqOut)}`);
	if (aqIn !== null) air.push(`inside ${Math.round(aqIn)}`);
	if (air.length) add(out, 'house:air', 'house', `Air quality index: ${air.join(', ')}.`);

	const use: string[] = [];
	const power = entNum(E.energyToday);
	if (power !== null) use.push(`power ${withUnit(power, unitOf(E.energyToday) || 'kWh')}`);
	const water = entNum(E.waterToday);
	if (water !== null) use.push(`water ${withUnit(water, unitOf(E.waterToday) || 'gal')}`);
	if (S.gasToday) use.push(`gas ${withUnit(S.gasToday.value, S.gasToday.unit)}`);
	if (use.length) add(out, 'house:usage', 'house', `Used so far today: ${use.join(', ')}.`);
}

// ------------------------------------------------------------------------------------ public

/** The candidates, in the order weather, calendar, headline, house. */
export function buildCandidates(tiers: Tiers): Candidate[] {
	const out: Candidate[] = [];
	weatherCandidates(tiers, out);
	calendarCandidates(out);
	headlineCandidates(out);
	houseCandidates(out);
	return out;
}

/**
 * The context block: not a candidate. `shown` are the Emergency and Act now lines on the board.
 * `showing` is the editor's own line when the board is showing it.
 */
export function buildContext(screen: string, tiers: Tiers, showing: string | null): EditorContext {
	const d = now();
	const tz = getTz();
	const wd = getConfig().entities.workdaySensor;
	const state = wd ? ent(wd)?.state : undefined;
	return {
		language: editorLang(),
		date: localISODate(d),
		weekday: new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'long' }).format(d),
		time: new Intl.DateTimeFormat('en-GB', {
			timeZone: tz,
			hour: '2-digit',
			minute: '2-digit',
			hourCycle: 'h23'
		}).format(d),
		screen,
		workday: state === 'on' ? true : state === 'off' ? false : null,
		already_shown: [...tiers.emergency, ...tiers.actNow].map((i) => i.text),
		showing_now: showing
	};
}

/** The fingerprint of a run's input: candidates, the screen, interests and policy. */
export function inputHash(candidates: readonly Candidate[], screen: string, interests: string, policy: string): string {
	return createHash('sha256')
		.update(JSON.stringify({ c: candidates.map((c) => [c.id, c.kind, c.text]), screen, interests, policy }))
		.digest('hex');
}
