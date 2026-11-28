/**
 * The viewmodel: every 1.x key built exactly as `buildViewmodel` did in
 * `legacy/server.js`, plus the four v2 keys. `screen` is real. `ambient`,
 * `tiers` and `layout` are typed placeholders at the bottom of this file that
 * row R6 replaces in wave 3.
 */

import { now } from '#lib/server/clock.ts';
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
import { S, ent, getCalTomorrow, getHaMeta, getTz } from '#lib/server/state.ts';
import { addDays, fmtClock, fmtDateLine, zonedParts } from '#lib/server/time.ts';
import type {
	Ambient,
	Layout,
	LegacyViewmodel,
	Screen,
	Tiers,
	Viewmodel
} from '#lib/types.ts';

function hhmmToMin(s: string): number {
	const [h, m] = s.split(':').map(Number);
	return h * 60 + m;
}

/**
 * The screen to show now: the 1.x client `daypart()` moved to the server.
 * Local time in the HA time zone from the server clock; the day parts from
 * config; `dayShows` for the daytime gap; `night` otherwise.
 */
export function screen(): Screen {
	const dp = getConfig().dayparts;
	const { h, mi } = zonedParts(now());
	const t = h * 60 + mi;
	if (t >= hhmmToMin(dp.morningStart) && t < hhmmToMin(dp.morningEnd)) return 'morning';
	if (t >= hhmmToMin(dp.eveningStart) && t < hhmmToMin(dp.eveningEnd)) return 'evening';
	if (t >= hhmmToMin(dp.morningEnd) && t < hhmmToMin(dp.eveningStart)) return dp.dayShows;
	return 'night';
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
function buildLegacy(): LegacyViewmodel {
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

/** Build a fresh viewmodel from the current state, config and clock. */
export function buildViewmodel(): Viewmodel {
	return {
		...buildLegacy(),
		ambient: placeholderAmbient(),
		tiers: placeholderTiers(),
		screen: screen(),
		layout: placeholderLayout()
	};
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

// ------------------------------------------------- placeholders (R6 swaps)
// Each v2 key is built by exactly one function below.

/** PLACEHOLDER (row R6 replaces): null numbers, the right units. */
export function placeholderAmbient(): Ambient {
	const m = getHaMeta();
	return {
		tempOut: null,
		humidity: null,
		windSpeed: null,
		windUnit: m.windUnit,
		tempUnit: m.tempUnit,
		tempIn: null,
		condition: null,
		next: null
	};
}

/** PLACEHOLDER (row R6 replaces with `computeTiers`). */
export function placeholderTiers(): Tiers {
	return { emergency: [], actNow: [] };
}

/** PLACEHOLDER (row R6 replaces): `dateLine` and `uiScale` are real, the rest is empty. */
export function placeholderLayout(): Layout {
	return {
		compact: 0,
		classes: 'screen',
		uiScale: getConfig().uiScale,
		dateLine: fmtDateLine(now()),
		morning: {
			powerBars: [],
			powerTotal: '',
			powerNow: null,
			axisStart: '',
			commuteIconPath: null,
			tempAlerting: false,
			aqiAlerting: false,
			tempOut: '—',
			tempIn: '—',
			aqiOut: '—',
			aqiIn: '—',
			rainProb: '—',
			rainCaption: '',
			railParts: [],
			agenda: []
		},
		evening: {
			powerBars: [],
			waterBars: [],
			powerTotal: '',
			waterTotal: '',
			gasTotal: null,
			axisStart: '',
			axisEnd: '',
			overnightAlerting: false,
			railParts: [],
			heading: '',
			agenda: [],
			overnightSize: ''
		},
		night: { tempsLine: '' },
		ambient: {
			temp: '—',
			tempSize: '',
			wind: '—',
			windLabel: '',
			humidity: '—',
			humidityLabel: '',
			inside: null,
			condition: null,
			nextLabel: '',
			next: null,
			railParts: []
		},
		emergency: { classes: 'rows-0' },
		actNow: { lines: [], more: null, classes: 'rows-0' }
	};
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
		ambient: placeholderAmbient(),
		tiers: placeholderTiers(),
		screen: 'night',
		layout: placeholderLayout()
	};
}
