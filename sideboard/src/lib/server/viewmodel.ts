/**
 * The viewmodel: every 1.x key built exactly as `buildViewmodel` did in
 * `legacy/server.js`, plus the four v2 keys: `ambient` (ambient.ts), `tiers`
 * (tiers/index.ts), `screen` and `layout` (layout.ts).
 */

import { buildAmbient, emptyAmbient } from '#lib/server/ambient.ts';
import { now, nowMs } from '#lib/server/clock.ts';
import { getConfig } from '#lib/server/config.ts';
import {
	adviceSentence,
	agendaToday,
	agendaTomorrow,
	alerts,
	bird,
	binsLine,
	closure,
	commute,
	countdown,
	entNum,
	eveningPrep,
	nightCondition,
	outdoorNow,
	overnight,
	rainToday,
	timedEvents,
	tomorrowCard
} from '#lib/server/derive.ts';
import { getClientStrings, getHour12, getLang, getLocale } from '#lib/server/i18n.ts';
import { getHeld, getModelStatus } from '#lib/server/llm.ts';
import { buildLayout, emptyLayout } from '#lib/server/layout.ts';
import {
	S,
	ent,
	getCalTomorrow,
	getNwsAlerts,
	getHaLink,
	getStates,
	getTz
} from '#lib/server/state.ts';
import { dayPartOf } from '#lib/server/tiers/helpers.ts';
import { computeTiers, offlineOnlyTiers } from '#lib/server/tiers/index.ts';
import { addDays, fmtClock, zonedParts } from '#lib/server/time.ts';
import type { Ambient, Layout, LegacyViewmodel, LlmView, Screen, Tiers, Viewmodel } from '#lib/types.ts';

/**
 * The screen to show now: the 1.x client `daypart()` moved to the server.
 * Local time in the HA time zone from the server clock; the day parts from
 * config; `dayShows` for the daytime gap; `night` otherwise.
 */
export function screen(): Screen {
	const dp = getConfig().dayparts;
	const { h, mi } = zonedParts(now());
	const part = dayPartOf(h * 60 + mi, dp);
	return part === 'day' ? dp.dayShows : part;
}

const round = (v: number | null): number | null => (v !== null ? Math.round(v) : null);

/** The sunrise and sunset clocks. A missing or unparseable sun entity gives nulls. */
function sunTimes(): { sunrise: string | null; sunset: string | null } {
	const sun = ent(getConfig().entities.sun);
	if (!sun) return { sunrise: null, sunset: null };
	const clock = (v: unknown): string | null => {
		const d = new Date(v as string);
		// 1.x threw here on a bad date and skipped the whole frame; a null keeps the board alive.
		return Number.isFinite(d.getTime()) ? fmtClock(d) : null;
	};
	const a = sun.attributes as Record<string, unknown>;
	return { sunrise: clock(a.next_rising), sunset: clock(a.next_setting) };
}

/** The 1.x keys, in the 1.x order. */
export function buildLegacy(): LegacyViewmodel {
	const C = getConfig();
	const L = getLang();
	const outdoorTemp = outdoorNow().temp;
	const indoorTemp = entNum(C.entities.indoorTemp);
	const rain = rainToday();
	const cd = countdown();
	const sun = sunTimes();

	const powerTotal = entNum(C.entities.energyToday);
	const waterTotal = entNum(C.entities.waterToday);
	const powerUnit =
		((ent(C.entities.energyToday)?.attributes as Record<string, unknown> | undefined)
			?.unit_of_measurement as string) || 'kWh';
	const waterUnit =
		((ent(C.entities.waterToday)?.attributes as Record<string, unknown> | undefined)
			?.unit_of_measurement as string) || 'gal';

	const firstUpTomorrow = timedEvents(getCalTomorrow())[0];
	const birdCard = bird();
	const tomorrowName = new Intl.DateTimeFormat(getLocale(), { timeZone: getTz(), weekday: 'long' })
		.format(addDays(now(), 1))
		.toUpperCase();

	return {
		generatedAt: now().toISOString(),
		tz: getTz(),
		haOk: S.haOk,
		locale: getLocale(),
		hour12: getHour12(),
		strings: getClientStrings(),
		dayparts: C.dayparts,
		alerts: alerts(),
		maxAlerts: C.maxAlerts,
		rail: {
			sunrise: sun.sunrise,
			sunset: sun.sunset,
			tempIn: round(indoorTemp),
			tempOut: round(outdoorTemp)
		},
		morning: {
			countdown: cd,
			agenda: agendaToday(cd.name),
			advice: adviceSentence(),
			temperature: {
				out: round(outdoorTemp),
				in: round(indoorTemp)
			},
			aqi: {
				out: entNum(C.entities.outdoorAqi),
				in: entNum(C.entities.indoorAqi)
			},
			rain: { prob: rain.prob, peak: rain.peak },
			power: {
				total: powerTotal,
				unit: powerUnit,
				nowKw: S.powerNowKw,
				hours: S.powerHours
			},
			bins: binsLine(),
			commute: commute(),
			bird: birdCard
		},
		evening: {
			tomorrowName,
			agenda: agendaTomorrow(),
			prep: eveningPrep(),
			bird: birdCard,
			overnight: overnight(),
			tomorrow: tomorrowCard(),
			power: { total: powerTotal, unit: powerUnit, hours: S.powerHours },
			water: { total: waterTotal, unit: waterUnit, hours: S.waterHours },
			gas: S.gasToday
		},
		night: {
			tempIn: round(indoorTemp),
			tempOut: round(outdoorTemp),
			condition: nightCondition(),
			closure: closure(),
			bird: birdCard,
			firstUp: firstUpTomorrow
				? `${L.firstUp} ${fmtClock(firstUpTomorrow.start)} · ${firstUpTomorrow.summary.toUpperCase()}`
				: null
		}
	};
}

/**
 * The Emergency and Act now tiers from the current state. A throw gives empty
 * tiers and one log line, never a failed frame. Empty before the first
 * successful states poll.
 */
export function buildTiers(): Tiers {
	try {
		const link = getHaLink();
		const env = {
			tz: getTz(),
			// The table's own tag ('en-US', 'es-MX'): the language the rest of the viewmodel speaks.
			language: getLang().locale,
			hour12: getHour12(),
			nwsAlerts: getNwsAlerts().map((a) => ({ event: a.event, ends: a.ends ?? null })),
			haOffline: link.offline,
			haOfflineSince: link.since
		};
		// Before the first states poll the entity map is empty, and every sensor would read "not found".
		// Only the offline item may show then. After a good start the last known states keep driving the rest.
		if (!S.haOk) return offlineOnlyTiers(getConfig(), env);
		return computeTiers(getStates(), getConfig(), now(), env);
	} catch (err) {
		console.error('tiers failed:', err);
		return { emergency: [], actNow: [] };
	}
}

function safeAmbient(): Ambient {
	try {
		return buildAmbient();
	} catch (err) {
		console.error('ambient failed:', err);
		return emptyAmbient();
	}
}

function safeLayout(legacy: LegacyViewmodel, ambient: Ambient, tiers: Tiers): Layout {
	try {
		return buildLayout(legacy, ambient, tiers);
	} catch (err) {
		console.error('layout failed:', err);
		return emptyLayout();
	}
}

/** Build a fresh viewmodel from the current state, config and clock. */
export function buildViewmodel(): Viewmodel {
	const legacy = buildLegacy();
	const ambient = safeAmbient();
	const tiers = buildTiers();
	return {
		...legacy,
		ambient,
		tiers,
		screen: screen(),
		layout: safeLayout(legacy, ambient, tiers),
		llm: llmView()
	};
}

/** New in 3: the held model composition and status, for the board and the stream. */
function llmView(): LlmView {
	const held = getHeld();
	const st = getModelStatus();
	return {
		status: st.state,
		at: st.at,
		error: st.error,
		model: st.model,
		composition: held ? held.composition : null,
		lightWindow: lightWindowNow()
	};
}

/** Light mode is daytime: 15 min after sunrise to 15 min before sunset. */
function lightWindowNow(): boolean {
	const sun = ent(getConfig().entities.sun);
	const a = (sun?.attributes ?? {}) as Record<string, unknown>;
	const parse = (v: unknown): number | null => {
		const d = new Date(v as string);
		return Number.isFinite(d.getTime()) ? d.getTime() : null;
	};
	const rise = parse(a.next_rising);
	const set = parse(a.next_setting);
	const t = nowMs();
	const W = 15 * 60_000;
	// next_rising is tomorrow's when the sun is already up: today's is then next_rising minus a day.
	const riseToday = rise !== null && set !== null && rise > set ? rise - 86_400_000 : rise;
	return riseToday !== null && set !== null && t >= riseToday + W && t <= set - W;
}

// ---------------------------------------------------------------- the cache

let last: Viewmodel | null = null;
let lastJson: string | null = null;

/**
 * Rebuild, store and return the JSON. A failed build is logged and keeps the
 * previous viewmodel; the return is null in that case.
 */
export function refreshViewmodel(): string | null {
	try {
		const vm = buildViewmodel();
		const json = JSON.stringify(vm);
		last = vm;
		lastJson = json;
		return json;
	} catch (err) {
		console.error('viewmodel build failed:', err);
		return null;
	}
}

/**
 * The last built viewmodel, always a complete object: before any poll it is
 * built on demand from the empty state, and should even that fail it is the
 * safe fallback. Never throws.
 */
export function getViewmodel(): Viewmodel {
	if (!last) refreshViewmodel();
	return last ?? fallbackViewmodel();
}

export function getViewmodelJson(): string {
	if (!lastJson) refreshViewmodel();
	return lastJson ?? JSON.stringify(fallbackViewmodel());
}

/** True once the first round of every poller has settled. */
export function isReady(): boolean {
	return S.ready;
}

/** Forget the cached viewmodel (tests). */
export function resetViewmodel(): void {
	last = null;
	lastJson = null;
}

// ------------------------------------------------------------ the fallback

/**
 * A complete viewmodel with no derived data, for the case where building the
 * real one throws. A page must never be empty (guardrail 19).
 */
function fallbackViewmodel(): Viewmodel {
	const C = getConfig();
	const L = getLang();
	const base: LegacyViewmodel = {
		generatedAt: now().toISOString(),
		tz: getTz(),
		haOk: false,
		locale: getLocale(),
		hour12: getHour12(),
		strings: getClientStrings(),
		dayparts: C.dayparts,
		alerts: [],
		maxAlerts: C.maxAlerts,
		rail: { sunrise: null, sunset: null, tempIn: null, tempOut: null },
		morning: {
			countdown: { label: L.today, clock: '—', leaveISO: null, name: L.nothingScheduled },
			agenda: [],
			advice: '',
			temperature: { out: null, in: null },
			aqi: { out: null, in: null },
			rain: { prob: 0, peak: null },
			power: { total: null, unit: 'kWh', nowKw: null, hours: [] },
			bins: null,
			commute: null,
			bird: null
		},
		evening: {
			tomorrowName: '',
			agenda: [],
			prep: null,
			bird: null,
			overnight: { main: '—', sub: '', alert: false },
			tomorrow: { main: '—', sub: '' },
			power: { total: null, unit: 'kWh', hours: [] },
			water: { total: null, unit: 'gal', hours: [] },
			gas: null
		},
		night: { tempIn: null, tempOut: null, condition: null, closure: null, bird: null, firstUp: null }
	};
	return {
		...base,
		ambient: emptyAmbient(),
		tiers: { emergency: [], actNow: [] },
		screen: 'night',
		layout: emptyLayout(),
		llm: { status: 'off', at: null, error: null, model: '', composition: null, lightWindow: false }
	};
}
