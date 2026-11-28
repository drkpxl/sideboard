/**
 * Derivation of the 1.x viewmodel keys. Ported from `legacy/server.js` with
 * the same rounding, null handling, sort orders and quirks: the parity test
 * compares the results deep-equal.
 *
 * The functions read from the state module (`S`), the config, the locale and
 * the server clock, as the 1.x ones did, so a test can set synthetic state and
 * a fixed `SIDEBOARD_NOW` and call them without any HTTP.
 */

import { now, nowMs } from '#lib/server/clock.ts';
import { getConfig } from '#lib/server/config.ts';
import { getHour12, getLang, getLocale } from '#lib/server/i18n.ts';
import {
	S,
	ent,
	getCalToday,
	getCalTomorrow,
	getDaily,
	getHaMeta,
	getHourly,
	getNwsAlerts,
	type CalEvent,
	type ForecastEntry,
	type NwsAlert
} from '#lib/server/state.ts';
import {
	addDays,
	fmtClock,
	fmtHourBare,
	fmtHourLabel,
	localISODate,
	localMidnight,
	zonedParts
} from '#lib/server/time.ts';
import type { Sentences } from '#lib/server/paint-strings.ts';
import type {
	AgendaItem,
	Alert,
	Bird,
	Closure,
	Commute,
	Countdown,
	HaState,
	OvernightCard,
	RainSummary,
	TomorrowCard
} from '#lib/types.ts';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Attrs = Record<string, any>;

function attrs(e: { attributes?: unknown } | null | undefined): Attrs {
	return (e?.attributes as Attrs | undefined) ?? {};
}

export function numeric(v: unknown): number | null {
	const n = parseFloat(v as string);
	return Number.isFinite(n) ? n : null;
}

export function entNum(id: string | null | undefined): number | null {
	return numeric(ent(id)?.state);
}

/** Advice thresholds are authored in °F; convert when HA runs metric. */
export function T(f: number): number {
	return getHaMeta().isMetric ? Math.round((f - 32) / 1.8) : f;
}

// Integrations love to stutter ("Side Door Door", "Garage Door Opener Garage").
// Drop any word that already appeared so display names read like a person wrote
// them, without asking anyone to rename entities in HA.
export function cleanName(raw: unknown): string {
	const seen = new Set<string>();
	const words = String(raw || '')
		.split(/\s+/)
		.filter((w) => {
			const k = w.toLowerCase().replace(/[^a-z0-9]/g, '');
			if (!k) return true;
			if (seen.has(k)) return false;
			seen.add(k);
			return true;
		});
	return words.join(' ') || String(raw || '');
}

export function listJoin(items: string[]): string {
	try {
		return new Intl.ListFormat(getLocale(), { style: 'long', type: 'conjunction' }).format(items);
	} catch {
		return items.join(', ');
	}
}

// ------------------------------------------------------------------ meters

/** One point of a history answer (`minimal_response`). */
export interface HistoryPoint {
	state: string;
	last_changed?: string;
	lu?: string;
}

// Bucket a cumulative day-meter history into per-hour deltas.
export function hourlyDeltas(points: HistoryPoint[], midnight: Date): (number | null)[] {
	const series = points
		.map((p) => ({ t: new Date((p.last_changed || p.lu) as string).getTime(), v: numeric(p.state) }))
		.filter((p): p is { t: number; v: number } => p.v !== null)
		.sort((a, b) => a.t - b.t);
	const out: (number | null)[] = [];
	const m0 = midnight.getTime();
	for (let h = 0; h < 24; h++) {
		const start = m0 + h * 3600000,
			end = start + 3600000;
		// Sum positive consecutive diffs so the midnight (or any) meter reset
		// inside an hour doesn't wipe out that hour's usage.
		let sum: number | null = null,
			prev: number | null = null;
		for (const p of series) {
			if (p.t >= end) break;
			if (p.t < start) {
				prev = p.v;
				continue;
			}
			if (prev !== null && p.v >= prev) sum = (sum ?? 0) + (p.v - prev);
			else if (sum === null) sum = 0;
			prev = p.v;
		}
		out.push(sum);
	}
	return out;
}

// ----------------------------------------------------------------- weather

// Current outdoor conditions: prefer the real NWS station observation,
// fall back to the forecast integration's modeled "now".
export function outdoorNow(): { temp: number | null; condition: string | undefined } {
	const C = getConfig();
	const nws = ent(C.entities.outdoorWeather);
	const apple = ent(C.entities.weather);
	const nwsLive = nws && !['unavailable', 'unknown', ''].includes(nws.state || '');
	return {
		temp: (nwsLive ? numeric(attrs(nws).temperature) : null) ?? numeric(attrs(apple).temperature),
		condition: nwsLive ? nws.state : apple?.state
	};
}

// ---------------------------------------------------- the outside temperature to paint

const DEAD = ['unavailable', 'unknown', ''];

/** True for an entity that exists and is not unavailable, unknown or empty. */
export const isLive = (e: HaState | null | undefined): e is HaState => !!e && !DEAD.includes(e.state ?? '');

/** The unit a sensor or weather entity names for its value, or '' when it names none. */
function unitText(v: unknown): string {
	return typeof v === 'string' ? v.trim() : '';
}

export interface Picked {
	value: number | null;
	/** Unit named by the source, '' when the source names none or there is no source. */
	unit: string;
}

/**
 * One value from its sensor, then the station entity, then the forecast entity.
 * `attr` is the weather attribute name and `unitAttr` the weather attribute that
 * carries its unit (wind only). Shared by `ambient` and every painted outside
 * temperature (D17).
 */
export function pickOutside(sensorId: string | null, attr: string, unitAttr?: string): Picked {
	const C = getConfig().entities;
	if (sensorId) {
		const s = ent(sensorId);
		const v = isLive(s) ? numeric(s.state) : null;
		if (v !== null) return { value: v, unit: unitText(attrs(s).unit_of_measurement) };
	}
	for (const id of [C.outdoorWeather, C.weather]) {
		const e = ent(id);
		if (!isLive(e)) continue;
		const v = numeric(attrs(e)[attr]);
		if (v !== null) return { value: v, unit: unitAttr ? unitText(attrs(e)[unitAttr]) : '' };
	}
	return { value: null, unit: '' };
}

/**
 * The outside temperature to paint (D17): the `outdoorTemp` sensor when set and
 * numeric, else the `outdoorWeather` entity's `temperature`, else the `weather`
 * entity's. Unrounded; null when no source has one. The 1.x keys keep
 * `outdoorNow` instead.
 */
export function outsideTemp(): number | null {
	return pickOutside(getConfig().entities.outdoorTemp, 'temperature').value;
}

export function todayHourly(): ForecastEntry[] {
	const today = localISODate();
	return getHourly().filter((f) => localISODate(new Date(f.datetime)) === today);
}

export function tomorrowDaily(): ForecastEntry | null {
	const tom = localISODate(addDays(now(), 1));
	return getDaily().find((f) => localISODate(new Date(f.datetime)) === tom) || null;
}

export function todayDaily(): ForecastEntry | null {
	const today = localISODate();
	return getDaily().find((f) => localISODate(new Date(f.datetime)) === today) || null;
}

export const RAINY = new Set(['rainy', 'pouring', 'lightning', 'lightning-rainy', 'hail', 'snowy-rainy']);
export const STORMY = new Set(['lightning', 'lightning-rainy']);
export const SNOWY = new Set(['snowy', 'snowy-rainy']);

export function conditionWord(c: string | null | undefined): string {
	return (getLang().conditions as Record<string, string>)[c as string] || (c ? c[0].toUpperCase() + c.slice(1) : '—');
}

export function rainToday(): RainSummary {
	const hours = todayHourly();
	const t = nowMs();
	const remaining = hours.filter((h) => new Date(h.datetime).getTime() >= t - 3600000);
	const probs = remaining.map((h) => numeric(h.precipitation_probability) ?? 0);
	if (!probs.length) {
		const d = todayDaily();
		return { prob: numeric(d?.precipitation_probability) ?? 0, peak: null };
	}
	const max = Math.max(...probs);
	const idx = probs.indexOf(max);
	return {
		prob: Math.round(max),
		peak: max >= 15 ? fmtHourLabel(new Date(remaining[idx].datetime)) : null
	};
}

export function firstRainHour(): string | null {
	const th = getConfig().rainProbThreshold;
	for (const h of todayHourly()) {
		if (new Date(h.datetime).getTime() < nowMs()) continue;
		if ((numeric(h.precipitation_probability) ?? 0) >= th || RAINY.has(h.condition as string)) {
			return fmtHourLabel(new Date(h.datetime));
		}
	}
	return null;
}

/**
 * The take-with-you text. `L` is the sentence table (default: the 1.x one) and
 * `temp` the outside temperature to use (default: the 1.x `outdoorNow` source;
 * null means none). The v2 screens pass the dash-free table and `outsideTemp()`.
 */
export function adviceSentence(L: Sentences = getLang(), temp?: number | null): string {
	const out = outdoorNow();
	const t = Math.round((temp === undefined ? out.temp : temp) ?? NaN);
	const hi = Math.round(numeric(todayDaily()?.temperature) ?? NaN);
	const lines: string[] = [];
	if (Number.isFinite(t)) {
		if (t < T(35)) lines.push(L.adviceFreezing(t));
		else if (t < T(50)) lines.push(L.adviceCold(t));
		else if (t < T(60)) lines.push(L.adviceCool(t));
		else if (t < T(70)) lines.push(Number.isFinite(hi) ? L.adviceMildHi(t, hi) : L.adviceMild(t));
		else lines.push(Number.isFinite(hi) && hi >= T(90) ? L.adviceHot(hi) : L.adviceWarm(t));
	}
	const rain = rainToday();
	if (RAINY.has(out.condition as string)) lines.push(L.umbrellaNow());
	else if (rain.prob >= getConfig().rainProbThreshold) {
		const from = firstRainHour();
		lines.push(from ? L.umbrellaFrom(from.replace(/[ap]m$/, '')) : L.umbrellaLikely());
	}
	return lines.slice(0, 2).join('\n');
}

// ---------------------------------------------------------------- calendar

export function timedEvents(list: CalEvent[]): CalEvent[] {
	return list.filter((e) => !e.allDay);
}

export function countdown(): Countdown {
	const L = getLang();
	const t = nowMs();
	const next = timedEvents(getCalToday()).find((e) => e.start.getTime() > t);
	if (next) {
		const leave = new Date(next.start.getTime() - getConfig().prepBufferMin * 60000);
		return {
			label: L.nextOut,
			clock: fmtClock(leave),
			leaveISO: leave.toISOString(),
			name: next.summary
		};
	}
	const tomorrow = timedEvents(getCalTomorrow())[0];
	if (tomorrow) {
		return {
			label: L.firstUpTomorrow,
			clock: fmtClock(tomorrow.start),
			leaveISO: null,
			name: tomorrow.summary
		};
	}
	return { label: L.today, clock: '—', leaveISO: null, name: L.nothingScheduled };
}

export function agendaToday(excludeSummary?: string): AgendaItem[] {
	const t = nowMs();
	const calToday = getCalToday();
	const upcoming = calToday.filter((e) => e.allDay || e.start.getTime() > t);
	const rows: AgendaItem[] = [];
	for (const e of upcoming) {
		if (
			!e.allDay &&
			e.summary === excludeSummary &&
			rows.length === 0 &&
			timedEvents(calToday).find((x) => x.summary === excludeSummary)
		)
			continue;
		rows.push({ time: e.allDay ? 'all day' : fmtClock(e.start), name: e.summary });
	}
	return rows.slice(0, 4);
}

export function agendaTomorrow(): AgendaItem[] {
	return getCalTomorrow()
		.map((e) => ({
			time: e.allDay ? 'all day' : fmtClock(e.start),
			name: e.summary
		}))
		.slice(0, 4);
}

/** The bins line. `L` is the sentence table (default: the 1.x one). */
export function binsLine(L: Sentences = getLang()): string | null {
	const mid = localMidnight();
	const tonightEnd = addDays(mid, 1).getTime() + 10 * 3600000; // through tomorrow 10am
	const ev = S.binsEvents
		.map((b) => ({ ...b, t: new Date(b.when).getTime() }))
		.filter((b) => b.t >= mid.getTime() && b.t <= tonightEnd)
		.sort((a, b) => a.t - b.t)[0];
	if (!ev) return null;
	const kinds = ev.kind
		.split(' & ')
		.map((k) => (L.kinds as Record<string, string>)[k] || k)
		.join(L.kindJoin);
	return L.binsTonight(kinds);
}

export function overnight(): OvernightCard {
	const L = getLang();
	const n = now();
	// The coming night's minimum lands in the early hours of tomorrow,
	// so tomorrow's daily row carries the overnight low.
	const d = todayDaily();
	const tom = tomorrowDaily();
	const low = Math.round(numeric(tom?.templow ?? d?.templow) ?? NaN);
	const nightHours = getHourly().filter((f) => {
		const t = new Date(f.datetime);
		return t > n && t.getTime() < localMidnight(addDays(n, 1)).getTime() + 8 * 3600000;
	});
	const stormy = nightHours.some((f) => STORMY.has(f.condition as string));
	const rainy = nightHours.some((f) => RAINY.has(f.condition as string));
	const snowy = nightHours.some((f) => SNOWY.has(f.condition as string));
	const cond = stormy
		? L.nightStorms
		: snowy
			? L.nightSnow
			: rainy
				? L.nightRain
				: conditionWord(nightHours[0]?.condition ?? d?.condition);
	const main = Number.isFinite(low) ? L.overnightLow(cond, low) : cond;
	let sub = '';
	if (rainy || stormy) sub = L.windowsClose;
	else if (Number.isFinite(low) && low >= T(55) && low <= T(68)) sub = L.windowsOpen;
	else if (Number.isFinite(low) && low < T(45)) sub = L.coldNight;
	else if (Number.isFinite(low) && low > T(68)) sub = L.warmNight;
	return { main, sub, alert: stormy };
}

export function tomorrowCard(): TomorrowCard {
	const L = getLang();
	const tom = tomorrowDaily();
	if (!tom) return { main: '—', sub: '' };
	const lo = Math.round(numeric(tom.templow) ?? NaN);
	const hi = Math.round(numeric(tom.temperature) ?? NaN);
	const prob = Math.round(numeric(tom.precipitation_probability) ?? 0);
	const uv = numeric(tom.uv_index);
	const bits = [conditionWord(tom.condition).toLowerCase()];
	if (prob >= 20) bits.push(L.pctRain(prob));
	else if (uv !== null) bits.push(L.uv(Math.round(uv)));
	return {
		main: Number.isFinite(lo) && Number.isFinite(hi) ? `${lo}° → ${hi}°` : '—',
		sub: bits.join(' · ')
	};
}

// Things to do before bed — and only those. Tomorrow's agenda is printed
// directly above this box, so a line that merely restates the first event
// there earns nothing; it is left out even when the box ends up empty.
/** The before-bed text. `L` is the sentence table (default: the 1.x one). */
export function eveningPrep(L: Sentences = getLang()): string | null {
	const lines: string[] = [];
	// An open door at bedtime outranks everything else here.
	const shut = closure();
	if (shut?.open) lines.push(L.stillOpen(shut.names as string));
	if (binsLine()) lines.push(L.binsGoOut());
	const tom = tomorrowDaily();
	if ((numeric(tom?.precipitation_probability) ?? 0) >= getConfig().rainProbThreshold) {
		lines.push(L.rainTomorrow());
	}
	return lines.length ? lines.slice(0, 2).join('\n') : null;
}

/** The night condition line. `L` is the sentence table (default: the 1.x one). */
export function nightCondition(L: Sentences = getLang()): string | null {
	const t0 = nowMs();
	const horizon = t0 + 8 * 3600000;
	const hours = getHourly().filter((f) => {
		const t = new Date(f.datetime).getTime();
		return t >= t0 - 3600000 && t <= horizon;
	});
	let runType: 'storms' | 'snow' | 'rain' | null = null,
		runEnd: Date | null = null;
	for (const f of hours) {
		const c = f.condition as string;
		const type = STORMY.has(c) ? 'storms' : SNOWY.has(c) ? 'snow' : RAINY.has(c) ? 'rain' : null;
		if (type && !runType) runType = type;
		if (runType) {
			if (type) runEnd = new Date(new Date(f.datetime).getTime() + 3600000);
			else break;
		}
	}
	if (runType && runEnd) {
		const c0 = hours[0]?.condition as string;
		const startSoon = hours[0] && (STORMY.has(c0) || RAINY.has(c0) || SNOWY.has(c0));
		const verb = runType === 'storms' ? L.nightStorms : runType === 'snow' ? L.nightSnow : L.nightRain;
		return startSoon
			? L.nightUntil(verb, fmtHourBare(zonedParts(runEnd).h))
			: L.nightLater(verb);
	}
	const gust = numeric(attrs(ent(getConfig().entities.weather)).wind_gust_speed);
	const windUnit = getHaMeta().windUnit;
	const gustLimit = windUnit === 'mph' ? 30 : windUnit === 'm/s' ? 13 : 48;
	if (gust !== null && gust >= gustLimit) return L.nightWindy(Math.round(gust));
	return null;
}

// ------------------------------------------------------------------ alerts

// Warnings that earn the band: anything named a Warning, or Severe/Extreme.
export function warningWorthy(event: string | undefined, severity: string | undefined): boolean {
	return /warning/i.test(event || '') || ['Severe', 'Extreme'].includes(severity as string);
}

export function activeNwsAlerts(): NwsAlert[] {
	const id = getConfig().entities.nwsAlertEntity;
	if (!id) return getNwsAlerts();
	const list = attrs(ent(id)).Alerts;
	if (!Array.isArray(list)) return [];
	return list
		.filter((a) => (a.Status ?? 'Actual') === 'Actual' && warningWorthy(a.Event, a.Severity))
		.map((a) => ({
			event: a.Event,
			headline: a.Headline,
			ends: a.Ends || a.Expires,
			severity: a.Severity
		}));
}

// Radon meters report either pCi/L (US) or Bq/m³; thresholds are authored in
// pCi/L against the EPA action level, so normalize on the way in.
export function radonPciL(): number | null {
	const e = ent(getConfig().entities.radonSensor);
	const v = numeric(e?.state);
	if (v === null) return null;
	const unit = String(attrs(e).unit_of_measurement || '').toLowerCase();
	return unit.includes('bq') ? v / 37 : v;
}

// Every alert currently active, most severe first. The band stacks them, so
// this returns all of them rather than winning a priority contest.
export function alerts(): Alert[] {
	const L = getLang();
	const C = getConfig();
	const out: Alert[] = [];

	// Life safety first.
	for (const id of C.entities.coSensors) {
		const e = ent(id);
		const ppm = numeric(e?.state);
		if (ppm === null || ppm < C.coAlertPpm) continue;
		const name = cleanName(attrs(e).friendly_name || id);
		out.push({
			text: L.coAlert(name, Math.round(ppm)),
			tile: null,
			// Bucket the id so a drifting reading re-chimes on real escalation only.
			id: `co:${id}:${Math.round(ppm / 10)}`
		});
	}

	for (const id of C.entities.leakSensors) {
		if (ent(id)?.state !== 'on') continue;
		const name = cleanName(attrs(ent(id)).friendly_name || id);
		out.push({ text: L.waterLeak(name), tile: null, id: `leak:${id}` });
	}

	for (const a of activeNwsAlerts()) {
		let text = a.event;
		if (a.ends) {
			const end = new Date(a.ends);
			const mer = getHour12() ? (zonedParts(end).h >= 12 ? ' PM' : ' AM') : '';
			text = L.alertUntil(text, fmtClock(end) + mer);
		}
		const tile = /freeze|frost|cold|winter|heat/i.test(a.event) ? 'temperature' : null;
		out.push({ text, tile, id: `nws:${a.event}:${a.ends || ''}` });
	}

	const radon = radonPciL();
	if (radon !== null && radon >= C.radonAlertPciL) {
		out.push({
			text: L.radonAlert(radon.toFixed(1)),
			tile: null,
			id: `radon:${Math.round(radon)}`
		});
	}

	const aqi = entNum(C.entities.outdoorAqi);
	if (aqi !== null && aqi >= C.aqiAlertThreshold) {
		const label = aqi >= 200 ? L.aqiVeryUnhealthy : aqi >= 150 ? L.aqiUnhealthy : L.aqiPoor;
		out.push({ text: L.aqiAlert(label, Math.round(aqi)), tile: 'aqi', id: `aqi:${Math.round(aqi / 25)}` });
	}

	return out;
}

// ----------------------------------------------------------------- closure

// Doors and garage covers as one list. A cover mid-travel counts as open;
// unavailable counts as closed, because a dead radio is not evidence of a
// door standing open and a false alarm at bedtime is worse than a miss.
export function openings(): { name: string; open: boolean }[] {
	const C = getConfig();
	const out: { name: string; open: boolean }[] = [];
	for (const id of C.entities.doorSensors) {
		const e = ent(id);
		if (!e || e.state === 'unavailable' || e.state === 'unknown') continue;
		out.push({ name: cleanName(attrs(e).friendly_name || id), open: e.state === 'on' });
	}
	for (const id of C.entities.garageDoors) {
		const e = ent(id);
		if (!e || e.state === 'unavailable' || e.state === 'unknown') continue;
		out.push({ name: cleanName(attrs(e).friendly_name || id), open: e.state !== 'closed' });
	}
	return out;
}

export function closure(): Closure | null {
	const L = getLang();
	const all = openings();
	if (!all.length) return null;
	const open = all.filter((o) => o.open);
	if (!open.length) return { text: L.allClosed(), open: false, names: null };
	const names = listJoin(open.map((o) => o.name));
	return { text: L.openList(names), open: true, names };
}

export function commute(): Commute | null {
	const L = getLang();
	const C = getConfig();
	const e = ent(C.entities.commuteSensor);
	const min = numeric(e?.state);
	if (min === null) return null;
	// Only when it is actually a commute: a workday, and someone home to leave.
	const wd = C.entities.workdaySensor;
	if (wd && ent(wd)?.state !== 'on') return null;
	const who = C.entities.commutePresence;
	if (who && ent(who)?.state !== 'home') return null;
	// Whatever icon the entity carries in HA travels with it, so the place a
	// sensor points at is labelled the way its owner already labelled it.
	const icon = String(attrs(e).icon || '').replace(/^mdi:/, '') || null;
	return {
		text: L.commuteTo(Math.round(min), cleanName(attrs(e).friendly_name || '')),
		route: attrs(e).route || null,
		icon
	};
}

export function bird(): Bird | null {
	const C = getConfig();
	const e = ent(C.entities.birdnetSensor);
	if (!e) return null;
	const a = attrs(e);
	const when = new Date(e.state);
	if (!Number.isFinite(when.getTime()) || !a.CommonName) return null;
	// Yesterday's bird is not news; stop showing it once it goes stale.
	const ageH = (nowMs() - when.getTime()) / 3600000;
	if (ageH > C.birdMaxAgeHours || ageH < -1) return null;
	// Confidence arrives as a 0–1 fraction on the attribute, a percent elsewhere.
	const conf = numeric(a.Confidence);
	const mer = getHour12() ? (zonedParts(when).h >= 12 ? ' PM' : ' AM') : '';
	return {
		name: a.CommonName,
		sci: a.ScientificName || null,
		when: fmtClock(when) + mer,
		source: a.sourceName ? cleanName(a.sourceName) : null,
		image: a.BirdImage?.URL || null,
		confidence: conf === null ? null : Math.round(conf <= 1 ? conf * 100 : conf)
	};
}
