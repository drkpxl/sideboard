/**
 * computeTiers (D5): the Emergency and Act now tiers as a pure function.
 *
 * No I/O, no clock (the caller passes `now`), no logging, no model calls, and
 * nothing is imported from the rest of `src/lib/server/`. Thresholds come from
 * config. It never throws: every check is isolated, and unknown shapes,
 * missing attributes and non-numeric states are skipped.
 */
import type { ActNowItem, Config, DayPartsConfig, EmergencyItem, HaState, HaStates, Tiers } from '#lib/types.ts';
import {
	clockText,
	cleanName,
	finite,
	hhmmToMin,
	inRange,
	numeric,
	zonedHourMinute
} from './helpers.ts';
import { tierStrings, type AqiBand, type SensorKind, type TierStrings } from './strings.ts';

export { TIER_STRINGS, tierStrings } from './strings.ts';
export type { TierStrings, SensorKind, AqiBand } from './strings.ts';

export interface TierEnv {
	/** IANA zone of the house, from HA config. Default 'UTC'. Used for the night day part and for clock times in text. */
	tz?: string;
	/** Language tag such as 'en', 'es', 'es-MX'. Default: config.language, then 'en'. Unknown languages fall back to English. */
	language?: string;
	/** Clock style for times in text. Default true. */
	hour12?: boolean;
	/** Weather warnings from direct NWS polling, already filtered to warning-worthy ones, used only when config.entities.nwsAlertEntity is not set. */
	nwsAlerts?: { event: string; ends?: string | null }[];
	/** True when Home Assistant is not answering (D16). Puts one `ha_offline` item first in `actNow`. Default false. */
	haOffline?: boolean;
	/** When Home Assistant last answered, for the "since" in the offline text. Null or absent: the text has no time. */
	haOfflineSince?: Date | null;
}

interface Ctx {
	states: HaStates;
	config: Config;
	now: Date;
	nowMs: number;
	tz: string;
	hour12: boolean;
	t: TierStrings;
	nwsAlerts: TierEnv['nwsAlerts'];
	haOffline: boolean;
	haOfflineSince: Date | null;
}

const HOUR_MS = 3_600_000;
const DEFAULT_CO_PPM = 9;
const DEFAULT_RADON_PCIL = 4;
const DEFAULT_AQI = 125;

// ---------------------------------------------------------------------------
// Lookups
// ---------------------------------------------------------------------------

function stateOf(ctx: Ctx, id: string): HaState | undefined {
	const states = ctx.states;
	if (!states || typeof states !== 'object' || !Object.hasOwn(states, id)) return undefined;
	const s = states[id];
	return s && typeof s === 'object' ? s : undefined;
}

function attrsOf(s: HaState | undefined): Record<string, unknown> {
	const a = s?.attributes;
	return a && typeof a === 'object' ? (a as Record<string, unknown>) : {};
}

/** A list of entity ids from config. Tolerates missing lists and null entries. */
function idList(v: unknown): string[] {
	if (!Array.isArray(v)) return [];
	const out: string[] = [];
	for (const x of v) if (typeof x === 'string' && x && !out.includes(x)) out.push(x);
	return out;
}

function idOf(v: unknown): string | null {
	return typeof v === 'string' && v ? v : null;
}

function placeOf(ctx: Ctx, id: string): string | undefined {
	const places = ctx.config.places;
	if (!places || typeof places !== 'object' || !Object.hasOwn(places, id)) return undefined;
	const p = places[id];
	return typeof p === 'string' && p.trim() ? p.trim() : undefined;
}

/** Place label, else the cleaned friendly name, else the entity id. */
function nameOf(ctx: Ctx, id: string, place: string | undefined): string {
	if (place) return place;
	const friendly = attrsOf(stateOf(ctx, id)).friendly_name;
	return cleanName(typeof friendly === 'string' && friendly ? friendly : id) || id;
}

const isBinary = (id: string) => id.startsWith('binary_sensor.');

function withPlace<T extends EmergencyItem | ActNowItem>(item: T, place: string | undefined): T {
	if (place) item.place = place;
	return item;
}

// ---------------------------------------------------------------------------
// Emergency tier
// ---------------------------------------------------------------------------

function emergencyItems(ctx: Ctx): EmergencyItem[] {
	const { config, t } = ctx;
	const out: EmergencyItem[] = [];
	const coLimit = finite(config.coAlertPpm) ?? DEFAULT_CO_PPM;

	for (const id of idList(config.entities?.coSensors)) {
		const s = stateOf(ctx, id);
		if (!s) continue;
		const place = placeOf(ctx, id);
		const name = nameOf(ctx, id, place);
		if (isBinary(id)) {
			if (s.state !== 'on') continue;
			out.push(withPlace({ id: `co:${id}`, kind: 'co', text: t.coDetected(name), entity: id }, place));
		} else {
			const ppm = numeric(s.state);
			if (ppm === null || ppm < coLimit) continue;
			out.push(
				withPlace(
					{ id: `co:${id}`, kind: 'co', text: t.coReading(name, Math.round(ppm)), entity: id },
					place
				)
			);
		}
	}

	for (const id of idList(config.entities?.smokeSensors)) {
		if (stateOf(ctx, id)?.state !== 'on') continue;
		const place = placeOf(ctx, id);
		out.push(
			withPlace(
				{ id: `smoke:${id}`, kind: 'smoke', text: t.smokeDetected(nameOf(ctx, id, place)), entity: id },
				place
			)
		);
	}

	for (const id of idList(config.entities?.leakSensors)) {
		if (stateOf(ctx, id)?.state !== 'on') continue;
		const place = placeOf(ctx, id);
		out.push(
			withPlace(
				{ id: `leak:${id}`, kind: 'leak', text: t.leakDetected(nameOf(ctx, id, place)), entity: id },
				place
			)
		);
	}

	return out;
}

// ---------------------------------------------------------------------------
// Act now: sensor health
// ---------------------------------------------------------------------------

/** Every safety sensor once, in the order co, smoke, leak (the emergency order). */
function safetySensors(ctx: Ctx): { id: string; kind: SensorKind }[] {
	const e = ctx.config.entities;
	const out: { id: string; kind: SensorKind }[] = [];
	const seen = new Set<string>();
	const add = (ids: string[], kind: SensorKind) => {
		for (const id of ids) {
			if (seen.has(id)) continue;
			seen.add(id);
			out.push({ id, kind });
		}
	};
	add(idList(e?.coSensors), 'co');
	add(idList(e?.smokeSensors), 'smoke');
	add(idList(e?.leakSensors), 'leak');
	return out;
}

/** Newest valid timestamp of `last_reported` and `last_updated`, in ms. Null when neither parses. */
function newestReport(s: HaState): number | null {
	let best: number | null = null;
	for (const raw of [s.last_reported, s.last_updated]) {
		if (typeof raw !== 'string') continue;
		const ms = Date.parse(raw);
		if (Number.isFinite(ms) && (best === null || ms > best)) best = ms;
	}
	return best;
}

function sensorHealthItems(ctx: Ctx): ActNowItem[] {
	const { t, config, nowMs } = ctx;
	const silentHours = finite(config.sensorSilentHours);
	const missing: ActNowItem[] = [];
	const unavailable: ActNowItem[] = [];
	const silent: ActNowItem[] = [];

	for (const { id, kind } of safetySensors(ctx)) {
		const place = placeOf(ctx, id);
		const label = t.sensorLabel(kind);
		const s = stateOf(ctx, id);
		if (!s) {
			// Not in the map, so there is no friendly name: label or entity id.
			missing.push(
				withPlace(
					{ id: `missing:${id}`, kind: 'sensor_missing', text: t.sensorMissing(label, place ?? id), entity: id },
					place
				)
			);
			continue;
		}
		const name = nameOf(ctx, id, place);
		const binary = isBinary(id);
		const offline =
			s.state === 'unavailable' || s.state === 'unknown' || (!binary && numeric(s.state) === null);
		if (offline) {
			unavailable.push(
				withPlace(
					{ id: `unavailable:${id}`, kind: 'sensor_unavailable', text: t.sensorOffline(label, name), entity: id },
					place
				)
			);
			continue;
		}
		// Binary sensors are exempt: a healthy one reports only on change.
		if (binary || silentHours === null || silentHours <= 0 || !Number.isFinite(nowMs)) continue;
		const newest = newestReport(s);
		if (newest === null) continue;
		const age = nowMs - newest;
		if (age <= silentHours * HOUR_MS) continue;
		const hours = Math.floor(age / HOUR_MS);
		const span = hours > 48 ? t.days(Math.floor(hours / 24)) : t.hours(Math.max(1, hours));
		silent.push(
			withPlace(
				{ id: `silent:${id}`, kind: 'sensor_silent', text: t.sensorSilent(label, span, name), entity: id },
				place
			)
		);
	}
	return [...missing, ...unavailable, ...silent];
}

// ---------------------------------------------------------------------------
// Act now: weather warnings
// ---------------------------------------------------------------------------

/** 1.x `warningWorthy`: anything named a Warning, or Severe/Extreme. */
function warningWorthy(event: unknown, severity: unknown): boolean {
	return /warning/i.test(String(event ?? '')) || severity === 'Severe' || severity === 'Extreme';
}

function nwsList(ctx: Ctx): { event: string; ends: string | null }[] {
	const entityId = idOf(ctx.config.entities?.nwsAlertEntity);
	const out: { event: string; ends: string | null }[] = [];
	if (entityId) {
		// 1.x `activeNwsAlerts`: status Actual, warning-worthy.
		const alerts = attrsOf(stateOf(ctx, entityId)).Alerts;
		if (!Array.isArray(alerts)) return out;
		for (const a of alerts) {
			if (!a || typeof a !== 'object') continue;
			const r = a as Record<string, unknown>;
			if ((r.Status ?? 'Actual') !== 'Actual' || !warningWorthy(r.Event, r.Severity)) continue;
			if (typeof r.Event !== 'string' || !r.Event) continue;
			const ends = r.Ends || r.Expires;
			out.push({ event: r.Event, ends: typeof ends === 'string' && ends ? ends : null });
		}
		return out;
	}
	const direct = ctx.nwsAlerts;
	if (!Array.isArray(direct)) return out;
	for (const a of direct) {
		if (!a || typeof a.event !== 'string' || !a.event) continue;
		out.push({ event: a.event, ends: typeof a.ends === 'string' && a.ends ? a.ends : null });
	}
	return out;
}

function offlineItem(t: TierStrings, tz: string, hour12: boolean, since: Date | null): ActNowItem {
	const clock = since ? clockText(since, tz, hour12) : null;
	return { id: 'ha_offline', kind: 'ha_offline', text: t.haOffline(clock) };
}

/** D16: one item, first in the list, while Home Assistant is not answering. No entity, no place. */
function offlineItems(ctx: Ctx): ActNowItem[] {
	return ctx.haOffline ? [offlineItem(ctx.t, ctx.tz, ctx.hour12, ctx.haOfflineSince)] : [];
}

/**
 * The tiers for a board that has never had an answer from Home Assistant: no
 * sensor item (every sensor would read "not found"), just the `ha_offline`
 * item when `env.haOffline` is true. Pure, never throws.
 */
export function offlineOnlyTiers(config: Config, env: TierEnv = {}): Tiers {
	try {
		if (env?.haOffline !== true) return { emergency: [], actNow: [] };
		const t = tierStrings(env.language ?? config?.language ?? 'en');
		const since = env.haOfflineSince instanceof Date ? env.haOfflineSince : null;
		return { emergency: [], actNow: [offlineItem(t, env.tz || 'UTC', env.hour12 ?? true, since)] };
	} catch {
		return { emergency: [], actNow: [] };
	}
}

function weatherItems(ctx: Ctx): ActNowItem[] {
	const out: ActNowItem[] = [];
	const seen = new Set<string>();
	for (const a of nwsList(ctx)) {
		const id = `nws:${a.event}:${a.ends ?? ''}`;
		if (seen.has(id)) continue;
		seen.add(id);
		let text = a.event;
		if (a.ends) {
			const clock = clockText(new Date(a.ends), ctx.tz, ctx.hour12);
			if (clock) text = ctx.t.warningUntil(a.event, clock);
		}
		out.push({ id, kind: 'weather_warning', text });
	}
	return out;
}

// ---------------------------------------------------------------------------
// Act now: readings
// ---------------------------------------------------------------------------

function unitOf(s: HaState | undefined): string {
	const u = attrsOf(s).unit_of_measurement;
	return typeof u === 'string' ? u : '';
}

function reading(ctx: Ctx, id: string | null): { id: string; state: HaState; value: number } | null {
	if (!id) return null;
	const state = stateOf(ctx, id);
	const value = numeric(state?.state);
	return state && value !== null ? { id, state, value } : null;
}

function readingItems(ctx: Ctx): ActNowItem[] {
	const { config, t } = ctx;
	const e = config.entities;
	const out: ActNowItem[] = [];

	// Radon, in pCi/L. 1.x converts Bq/m3 by dividing by 37.
	const radon = reading(ctx, idOf(e?.radonSensor));
	const radonLimit = finite(config.radonAlertPciL) ?? DEFAULT_RADON_PCIL;
	if (radon) {
		const pci = unitOf(radon.state).toLowerCase().includes('bq') ? radon.value / 37 : radon.value;
		if (pci >= radonLimit) {
			out.push(
				withPlace(
					{ id: 'radon', kind: 'radon', text: t.radonHigh(pci.toFixed(1)), entity: radon.id },
					placeOf(ctx, radon.id)
				)
			);
		}
	}

	const tempLow = finite(config.indoorTempLow);
	const temp = tempLow === null ? null : reading(ctx, idOf(e?.indoorTemp));
	if (temp && tempLow !== null && temp.value <= tempLow) {
		out.push(
			withPlace(
				{
					id: 'temp_low',
					kind: 'temp_low',
					text: t.tempLow(`${Math.round(temp.value)}${unitOf(temp.state)}`),
					entity: temp.id
				},
				placeOf(ctx, temp.id)
			)
		);
	}

	const humidityHigh = finite(config.indoorHumidityHigh);
	const humidity = humidityHigh === null ? null : reading(ctx, idOf(e?.indoorHumidity));
	if (humidity && humidityHigh !== null && humidity.value >= humidityHigh) {
		out.push(
			withPlace(
				{
					id: 'humidity_high',
					kind: 'humidity_high',
					text: t.humidityHigh(`${Math.round(humidity.value)}${unitOf(humidity.state) || '%'}`),
					entity: humidity.id
				},
				placeOf(ctx, humidity.id)
			)
		);
	}

	const aqi = reading(ctx, idOf(e?.outdoorAqi));
	const aqiLimit = finite(config.aqiAlertThreshold) ?? DEFAULT_AQI;
	if (aqi && aqi.value >= aqiLimit) {
		const band: AqiBand = aqi.value >= 200 ? 'veryUnhealthy' : aqi.value >= 150 ? 'unhealthy' : 'poor';
		out.push(
			withPlace(
				{
					id: 'aqi',
					kind: 'aqi',
					text: t.aqiHigh(t.aqiBand(band), Math.round(aqi.value)),
					entity: aqi.id
				},
				placeOf(ctx, aqi.id)
			)
		);
	}

	return out;
}

// ---------------------------------------------------------------------------
// Act now: doors, night only
// ---------------------------------------------------------------------------

/**
 * Night is everything that is not morning, not evening and not the gap between
 * them (1.x client `daypart()`), with day parts allowed to wrap midnight.
 */
function isNight(ctx: Ctx): boolean {
	const hm = zonedHourMinute(ctx.now, ctx.tz);
	if (!hm) return false;
	const t = hm.h * 60 + hm.mi;
	const dp: Partial<DayPartsConfig> = ctx.config.dayparts ?? {};
	const morningStart = hhmmToMin(dp.morningStart, 5 * 60 + 30);
	const morningEnd = hhmmToMin(dp.morningEnd, 9 * 60 + 30);
	const eveningStart = hhmmToMin(dp.eveningStart, 16 * 60 + 30);
	const eveningEnd = hhmmToMin(dp.eveningEnd, 22 * 60 + 30);
	return !(
		inRange(t, morningStart, morningEnd) ||
		inRange(t, eveningStart, eveningEnd) ||
		inRange(t, morningEnd, eveningStart)
	);
}

function doorItems(ctx: Ctx): ActNowItem[] {
	if (!isNight(ctx)) return [];
	const e = ctx.config.entities;
	const out: ActNowItem[] = [];
	const seen = new Set<string>();
	const add = (ids: string[], isOpen: (state: string) => boolean) => {
		for (const id of ids) {
			if (seen.has(id)) continue;
			const s = stateOf(ctx, id);
			if (!s || s.state === 'unavailable' || s.state === 'unknown' || !isOpen(s.state)) continue;
			seen.add(id);
			const place = placeOf(ctx, id);
			out.push(
				withPlace(
					{ id: `door:${id}`, kind: 'door_open', text: ctx.t.doorOpen(nameOf(ctx, id, place)), entity: id },
					place
				)
			);
		}
	};
	add(idList(e?.doorSensors), (st) => st === 'on');
	add(idList(e?.garageDoors), (st) => st !== 'closed');
	return out;
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

function safely<T>(fn: () => T[]): T[] {
	try {
		return fn();
	} catch {
		return [];
	}
}

export function computeTiers(states: HaStates, config: Config, now: Date, env: TierEnv = {}): Tiers {
	const safeEnv = env ?? {};
	const language = safeEnv.language ?? config?.language ?? 'en';
	const nowMs = now instanceof Date ? now.getTime() : NaN;
	const ctx: Ctx = {
		states,
		config,
		now: now instanceof Date ? now : new Date(NaN),
		nowMs,
		tz: typeof safeEnv.tz === 'string' && safeEnv.tz ? safeEnv.tz : 'UTC',
		hour12: safeEnv.hour12 ?? true,
		t: tierStrings(language),
		nwsAlerts: safeEnv.nwsAlerts,
		haOffline: safeEnv.haOffline === true,
		haOfflineSince: safeEnv.haOfflineSince instanceof Date ? safeEnv.haOfflineSince : null
	};
	if (!config || typeof config !== 'object') return { emergency: [], actNow: [] };

	return {
		emergency: safely(() => emergencyItems(ctx)),
		actNow: [
			...safely(() => offlineItems(ctx)),
			...safely(() => sensorHealthItems(ctx)),
			...safely(() => weatherItems(ctx)),
			...safely(() => readingItems(ctx)),
			...safely(() => doorItems(ctx))
		]
	};
}
