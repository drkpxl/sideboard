/**
 * Server state: the `S` object the pollers fill and the derivation reads,
 * plus the Home Assistant meta (time zone, units, locale).
 *
 * Entities keep the FULL `HaState` (`last_changed`, `last_updated` and
 * `last_reported` included) because the v2 tier checks need them. `getStates()`
 * is what wave 3 hands to `computeTiers`.
 */

import { nowMs } from '#lib/server/clock.ts';
import { editorSettings, getConfig } from '#lib/server/config.ts';
import { haConfigured } from '#lib/server/ha.ts';
import { getHour12, getLocale, resolveLocale } from '#lib/server/i18n.ts';
import { toCatalogEntry, type CatalogEntry } from '#lib/server/setup.ts';
import type { GasToday, HaState, HaStates } from '#lib/types.ts';

/** A calendar event as the pollers normalise it. */
export interface CalEvent {
	summary: string;
	startISO: string;
	allDay: boolean;
	start: Date;
}

/** A bins pickup: `kind` is e.g. "trash" or "trash & recycling". */
export interface BinsEvent {
	when: string;
	kind: string;
}

/** One forecast row from `weather.get_forecasts`. Fields vary by integration. */
export interface ForecastEntry {
	datetime: string;
	condition?: string;
	temperature?: number | string | null;
	templow?: number | string | null;
	precipitation_probability?: number | string | null;
	uv_index?: number | string | null;
	[key: string]: unknown;
}

/** An active weather warning, from the NWS entity or the direct poll. */
export interface NwsAlert {
	event: string;
	headline?: string;
	ends?: string;
	severity?: string;
}

export interface HaMeta {
	/** IANA zone. */
	tz: string;
	isMetric: boolean;
	/** e.g. "mph". */
	windUnit: string;
	/** e.g. "°F". */
	tempUnit: string;
	/** BCP 47 tag the viewmodel uses. */
	locale: string;
	/** HA's own language, or null before the config call. */
	language: string | null;
	hour12: boolean;
	/** "lat,lon" for api.weather.gov, or null. */
	nwsPoint: string | null;
}

interface MetaState {
	tz: string;
	isMetric: boolean;
	windUnit: string;
	tempUnit: string;
	language: string | null;
	nwsPoint: string | null;
	/** True once HA's config has been applied (or a test pretends it was). */
	loaded: boolean;
}

const META_DEFAULTS: MetaState = {
	tz: 'America/Denver', // replaced by the HA config at startup
	isMetric: false,
	windUnit: 'mph',
	tempUnit: '°F',
	language: null,
	nwsPoint: null,
	loaded: false
};
const META: MetaState = { ...META_DEFAULTS };

interface ServerState {
	entities: HaStates;
	/** Slim records for /setup: the entities that fit some add-on option, not just the tracked ones. */
	catalog: CatalogEntry[];
	calToday: CalEvent[];
	calTomorrow: CalEvent[];
	binsEvents: BinsEvent[];
	daily: ForecastEntry[];
	hourly: ForecastEntry[];
	/** 24 numbers (per hour, entity units); null for an hour with no data. */
	powerHours: (number | null)[];
	waterHours: (number | null)[];
	powerNowKw: number | null;
	gasToday: GasToday | null;
	nwsAlerts: NwsAlert[];
	haOk: boolean;
	lastError: string | null;
	/** Consecutive failed `/api/states` polls since the last good one (D16). */
	statesFailures: number;
	/** Server clock (ms) of the last successful `/api/states` poll, or null when there has been none. */
	lastStatesOkMs: number | null;
	/** True once the first round of every poller has settled. */
	ready: boolean;
}

function freshState(): ServerState {
	return {
		entities: {},
		catalog: [],
		calToday: [],
		calTomorrow: [],
		binsEvents: [],
		daily: [],
		hourly: [],
		powerHours: [],
		waterHours: [],
		powerNowKw: null,
		gasToday: null,
		nwsAlerts: [],
		haOk: false,
		lastError: null,
		statesFailures: 0,
		lastStatesOkMs: null,
		ready: false
	};
}

export const S: ServerState = freshState();

/** Every entity id the config names, once each. */
export function trackedIds(): string[] {
	const e = getConfig().entities;
	const ids = [
		e.weather,
		e.outdoorWeather,
		e.sun,
		e.indoorTemp,
		e.indoorHumidity,
		e.outdoorTemp,
		e.outdoorHumidity,
		e.outdoorWind,
		e.outdoorAqi,
		e.indoorAqi,
		e.energyToday,
		e.waterToday,
		e.gasTotal,
		e.nwsAlertEntity,
		...e.leakSensors,
		...e.coSensors,
		...e.smokeSensors,
		...e.doorSensors,
		...e.garageDoors,
		e.radonSensor,
		e.birdnetSensor,
		e.commuteSensor,
		e.workdaySensor,
		e.commutePresence,
		...e.marketEntities
	].filter((x): x is string => Boolean(x));
	// The feeds the editor reads headlines from: their `title` and `titles` attributes stay on the server.
	ids.push(...editorSettings().feeds);
	return [...new Set(ids)];
}

/**
 * Replace the tracked entities with those present in a `/api/states` answer.
 * An entity that vanished from HA vanishes from the map; one that never
 * existed is absent. Marks `haOk`.
 */
export function applyStatesPoll(all: HaState[]): void {
	const tracked = new Set(trackedIds());
	const next: HaStates = {};
	const catalog: CatalogEntry[] = [];
	for (const e of all) {
		// A null or malformed entry in the list is skipped, not fatal.
		if (e && typeof e.entity_id === 'string' && tracked.has(e.entity_id)) next[e.entity_id] = e;
		// The same poll feeds /setup: a slim record of every entity that fits some option.
		try {
			const c = toCatalogEntry(e);
			if (c) catalog.push(c);
		} catch {
			// a malformed entry is skipped
		}
	}
	S.entities = next;
	S.catalog = catalog;
	S.haOk = true;
	S.statesFailures = 0;
	S.lastStatesOkMs = nowMs();
}

/** A states poll failed (D16). Counts toward the offline rule. */
export function recordStatesFailure(): void {
	S.statesFailures += 1;
}

/** Failed states polls in a row that make Home Assistant "offline". */
export const HA_OFFLINE_AFTER = 3;

/**
 * Whether Home Assistant is answering (D16). Offline when the last three
 * states polls in a row failed, or when no token or URL is configured at all.
 * One good poll clears it. `since` is the server-clock time of the last good
 * states poll, or null when there has never been one.
 */
export function getHaLink(): { offline: boolean; since: Date | null } {
	const offline = !haConfigured() || S.statesFailures >= HA_OFFLINE_AFTER;
	return { offline, since: S.lastStatesOkMs != null ? new Date(S.lastStatesOkMs) : null };
}

/** Tracked entities present in the last `/api/states` poll, full `HaState` each. */
export function getStates(): HaStates {
	return S.entities;
}

/** The slim records of the entities that fit some add-on option, from the last states poll (/setup). Read only. */
export function getCatalog(): readonly CatalogEntry[] {
	return S.catalog;
}

export function ent(id: string | null | undefined): HaState | null {
	return (id && S.entities[id]) || null;
}

export function getCalToday(): CalEvent[] {
	return S.calToday;
}
export function getCalTomorrow(): CalEvent[] {
	return S.calTomorrow;
}
export function getDaily(): ForecastEntry[] {
	return S.daily;
}
export function getHourly(): ForecastEntry[] {
	return S.hourly;
}
/** Alerts from the direct api.weather.gov poll (not the NWS entity). */
export function getNwsAlerts(): NwsAlert[] {
	return S.nwsAlerts;
}

export function getTz(): string {
	return META.tz;
}

export function getHaMeta(): HaMeta {
	return {
		tz: META.tz,
		isMetric: META.isMetric,
		windUnit: META.windUnit,
		tempUnit: META.tempUnit,
		locale: getLocale(),
		language: META.language,
		hour12: getHour12(),
		nwsPoint: META.nwsPoint
	};
}

/** The parts of HA's `GET /api/config` the board uses. */
export interface HaConfigAnswer {
	time_zone?: string;
	language?: string;
	latitude?: number;
	longitude?: number;
	unit_system?: { temperature?: string; wind_speed?: string };
}

/** Apply HA's config: zone, units, language (which resolves the locale) and the NWS point. */
export function applyHaConfig(cfg: HaConfigAnswer): void {
	META.tz = cfg.time_zone || META.tz;
	META.tempUnit = cfg.unit_system?.temperature || META.tempUnit;
	META.isMetric = cfg.unit_system?.temperature === '°C';
	META.windUnit = cfg.unit_system?.wind_speed || 'mph';
	META.language = cfg.language ?? null;
	resolveLocale(cfg.language);
	if (cfg.latitude && cfg.longitude) {
		META.nwsPoint = `${cfg.latitude.toFixed(4)},${cfg.longitude.toFixed(4)}`;
	}
	META.loaded = true;
}

/** True once HA's zone, units and language have been fetched. Until then the defaults are in use. */
export function isMetaLoaded(): boolean {
	return META.loaded;
}

/** Reset every piece of state and meta to its starting value (tests). */
export function resetState(): void {
	Object.assign(S, freshState());
	Object.assign(META, META_DEFAULTS);
}

/** Override meta fields directly (tests). Does not touch the locale. Counts as loaded unless `loaded` says otherwise. */
export function setMetaForTest(m: Partial<MetaState>): void {
	Object.assign(META, { loaded: true }, m);
}
