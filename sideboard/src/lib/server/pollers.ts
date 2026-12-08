/**
 * Pollers. Same requests, query strings, bodies and intervals as 1.x, so one
 * mock Home Assistant serves both servers.
 *
 * Every loop runs its first round immediately and all of them concurrently,
 * so readiness takes one round trip. `isReady()` turns true once the first
 * round of EVERY poller has settled, fulfilled or rejected.
 */

import { logClockMode, nowMs } from '#lib/server/clock.ts';
import { getConfig, loadConfig } from '#lib/server/config.ts';
import { hourlyDeltas, numeric, warningWorthy } from '#lib/server/derive.ts';
import { ha, haConfigured, initHa } from '#lib/server/ha.ts';
import { getLocale, getHour12, resolveLocale } from '#lib/server/i18n.ts';
import { broadcast } from '#lib/server/sse.ts';
import {
	getHeld,
	getModelStatus,
	runOnce,
	safetyFromState,
	setSafetyLines,
	startModelLoop,
	stopModelLoop
} from '#lib/server/llm.ts';
import {
	S,
	applyHaConfig,
	applyStatesPoll,
	ent,
	getHaMeta,
	isMetaLoaded,
	recordStatesFailure,
	type BinsEvent,
	type CalEvent,
	type HaConfigAnswer
} from '#lib/server/state.ts';
import { addDays, localMidnight, zoneOffset } from '#lib/server/time.ts';
import type { HaState } from '#lib/types.ts';

/* eslint-disable @typescript-eslint/no-explicit-any */

export async function pollStates(): Promise<void> {
	// HA may not have been up at start: until its zone and units are known, ask again before each poll.
	if (!isMetaLoaded() && haConfigured()) await fetchHaMeta();
	let all: HaState[];
	try {
		all = await ha('/api/states');
	} catch (err) {
		recordStatesFailure();
		throw err;
	}
	// A 200 that is not a list counts as a failed poll, so `ha_offline` can still trip.
	if (!Array.isArray(all)) {
		recordStatesFailure();
		throw new Error('HA /api/states -> answer is not a list');
	}
	applyStatesPoll(all);
}

function normEvent(e: any): CalEvent {
	const startRaw = e.start?.dateTime || e.start?.date;
	const allDay = !e.start?.dateTime;
	return {
		summary: (e.summary || '').trim(),
		startISO: startRaw,
		allDay,
		start: allDay ? new Date(`${startRaw}T00:00:00${zoneOffset()}`) : new Date(startRaw)
	};
}

export async function pollCalendar(): Promise<void> {
	const cal = getConfig().entities.familyCalendar;
	if (!cal) return;
	const extras = [...new Set(getConfig().entities.calendars)].filter((id) => id !== cal);
	const mid = localMidnight();
	const ranges = [
		[mid, addDays(mid, 1)],
		[addDays(mid, 1), addDays(mid, 2)]
	];
	const fetchCal = (id: string, [a, b]: Date[]): Promise<any[]> =>
		ha(`/api/calendars/${id}?start=${a.toISOString()}&end=${b.toISOString()}`);
	const [today, tomorrow] = await Promise.all(ranges.map((r) => fetchCal(cal, r)));
	const prep = (evts: any[], source?: string) =>
		evts
			.map(normEvent)
			.filter((e) => e.summary)
			.map((e) => (source ? { ...e, calendar: source } : e));
	let todayAll = prep(today);
	let tomorrowAll = prep(tomorrow);
	// Extra calendars are optional: one that fails is skipped, the rest still paint.
	const more = await Promise.all(
		extras.map(async (id) => {
			try {
				const [t, n] = await Promise.all(ranges.map((r) => fetchCal(id, r)));
				return [prep(t, id), prep(n, id)] as const;
			} catch {
				return [[], []] as const;
			}
		})
	);
	for (const [t, n] of more) {
		todayAll = todayAll.concat(t);
		tomorrowAll = tomorrowAll.concat(n);
	}
	const order = (evts: CalEvent[]) =>
		evts.sort((a, b) =>
			a.allDay !== b.allDay ? (a.allDay ? -1 : 1) : a.start.getTime() - b.start.getTime()
		);
	S.calToday = order(todayAll);
	S.calTomorrow = order(tomorrowAll);
}

export async function pollBins(): Promise<void> {
	const src = getConfig().entities.binsSource;
	if (!src) {
		S.binsEvents = [];
		return;
	}
	// Built aside: a network blip must not wipe the line shown until the next good poll.
	const events: BinsEvent[] = [];
	const mid = localMidnight();
	const horizon = addDays(mid, 2);
	const classify = (t: string): string | null => {
		const kinds: string[] = [];
		if (/trash|garbage|waste/i.test(t)) kinds.push('trash');
		if (/recycl/i.test(t)) kinds.push('recycling');
		if (/compost|yard/i.test(t)) kinds.push('compost');
		if (!kinds.length && /\bbins?\b/i.test(t)) kinds.push('bins');
		return kinds.length ? kinds.join(' & ') : null;
	};
	try {
		if (src.startsWith('calendar.')) {
			const evts: any[] = await ha(
				`/api/calendars/${src}?start=${mid.toISOString()}&end=${horizon.toISOString()}`
			);
			for (const e of evts) {
				const n = normEvent(e);
				const kind = classify(n.summary);
				if (kind) events.push({ when: n.start.toISOString(), kind });
			}
		} else if (src.startsWith('todo.')) {
			const resp = await ha(`/api/services/todo/get_items?return_response`, {
				method: 'POST',
				body: JSON.stringify({ entity_id: src, status: 'needs_action' })
			});
			const items: any[] = resp?.service_response?.[src]?.items || [];
			for (const it of items) {
				const kind = classify(it.summary || '');
				const due = it.due;
				if (!kind || !due) continue;
				const when = due.length <= 10 ? new Date(`${due}T00:00:00${zoneOffset()}`) : new Date(due);
				if (when >= mid && when < horizon) events.push({ when: when.toISOString(), kind });
			}
		}
		S.binsEvents = events;
	} catch (err) {
		// Bins source not set up yet: footer simply stays hidden.
		if (!/-> 404|-> 400|-> 500/.test(String((err as Error).message))) throw err;
		S.binsEvents = [];
	}
}

export async function pollForecast(): Promise<void> {
	const w = getConfig().entities.weather;
	if (!w) return;
	const call = (type: string) =>
		ha(`/api/services/weather/get_forecasts?return_response`, {
			method: 'POST',
			body: JSON.stringify({ entity_id: w, type })
		}).then((r) => r?.service_response?.[w]?.forecast || []);
	const [daily, hourly] = await Promise.all([call('daily'), call('hourly')]);
	S.daily = daily;
	S.hourly = hourly;
}

export async function pollHistory(): Promise<void> {
	const C = getConfig();
	const mid = localMidnight();
	const startArg = mid.toISOString();
	const q = (id: string | null): Promise<any[]> =>
		!id
			? Promise.resolve([])
			: ha(
					`/api/history/period/${startArg}?filter_entity_id=${id}&minimal_response&no_attributes`
				).then((r) => r?.[0] || []);

	const [energy, water, gas] = await Promise.all([
		q(C.entities.energyToday),
		q(C.entities.waterToday),
		q(C.entities.gasTotal)
	]);

	S.powerHours = hourlyDeltas(energy, mid);
	S.waterHours = hourlyDeltas(water, mid);

	// Live kW: slope of the cumulative day meter over the last ~10 minutes.
	const pts = energy
		.map((p) => ({ t: new Date(p.last_changed).getTime(), v: numeric(p.state) }))
		.filter((p): p is { t: number; v: number } => p.v !== null);
	const t0 = nowMs();
	const recent = pts.filter((p) => t0 - p.t < 12 * 60000);
	if (recent.length >= 2) {
		const a = recent[0],
			b = recent[recent.length - 1];
		const hours = (b.t - a.t) / 3600000;
		S.powerNowKw = hours > 0 && b.v >= a.v ? (b.v - a.v) / hours : null;
	} else {
		S.powerNowKw = null;
	}

	// Gas: day total is the delta on the cumulative meter. If it counts in ft³
	// we convert to therms; any other unit (m³ etc.) is shown as-is.
	const gasVals = gas.map((p) => numeric(p.state)).filter((v): v is number => v !== null);
	const gasUnit = String(
		(ent(C.entities.gasTotal)?.attributes as any)?.unit_of_measurement || ''
	);
	const gasDelta =
		gasVals.length >= 2
			? Math.max(0, gasVals[gasVals.length - 1] - gasVals[0])
			: gasVals.length
				? 0
				: null;
	if (gasDelta === null) S.gasToday = null;
	else if (/ft³|ft3/i.test(gasUnit)) {
		S.gasToday = { value: gasDelta * C.gasThermsPerFt3, unit: 'therm' };
	} else {
		S.gasToday = { value: gasDelta, unit: gasUnit };
	}
}

export async function pollNws(): Promise<void> {
	const C = getConfig();
	// When an HA alert entity (e.g. the HACS "NWS Alerts" integration) is
	// configured, it is the source of truth and we skip direct polling.
	if (C.entities.nwsAlertEntity) return;
	if (!C.nws?.enabled) return;
	const point = getHaMeta().nwsPoint;
	if (!point) return;
	const res = await fetch(`https://api.weather.gov/alerts/active?point=${point}`, {
		headers: { 'User-Agent': C.nws.userAgent, Accept: 'application/geo+json' },
		signal: AbortSignal.timeout(15000)
	});
	if (!res.ok) throw new Error(`NWS -> ${res.status}`);
	const data = await res.json();
	S.nwsAlerts = (data.features || [])
		.map((f: any) => f.properties)
		.filter((p: any) => p && p.status === 'Actual')
		.filter((p: any) => warningWorthy(p.event, p.severity))
		.map((p: any) => ({
			event: p.event,
			headline: p.headline,
			ends: p.ends || p.expires,
			severity: p.severity
		}));
}

// -------------------------------------------------------------------- loops

type Timer = ReturnType<typeof setInterval>;

interface Runtime {
	started: boolean;
	/** Set from the moment `startBackend` begins, so a second call never starts twice. */
	starting: Promise<void> | null;
	timers: Timer[];
	stop: () => void;
}

// A dev-server module reload resets this module but not the process, so the
// previous run's timers are found on `globalThis` and cleared before a new start.
const KEY = Symbol.for('sideboard.runtime');
const g = globalThis as unknown as Record<symbol, Runtime | undefined>;

const runtime: Runtime = {
	started: false,
	starting: null,
	timers: [],
	stop() {
		for (const t of this.timers) clearInterval(t);
		this.timers = [];
		this.started = false;
		this.starting = null;
	}
};

/** Last logged failure per poller, so a dead HA logs one line, not one per interval. */
const lastLogged = new Map<string, string>();

function loop(fn: () => Promise<void>, ms: number, name: string): Promise<void> {
	// A run that outlasts its interval (HA hanging) must not be joined by a second one.
	let running = false;
	const run = async () => {
		if (running) return;
		running = true;
		try {
			await fn();
			S.lastError = null;
			lastLogged.delete(name);
			setSafetyLines(safetyFromState());
		} catch (err) {
			const msg = (err as Error).message;
			S.lastError = `${name}: ${msg}`;
			if (lastLogged.get(name) !== msg) {
				console.error(new Date().toISOString(), name, msg);
				lastLogged.set(name, msg);
			}
		}
		try {
			broadcast();
		} catch (err) {
			console.error('broadcast failed:', (err as Error).message);
		} finally {
			running = false;
		}
	};
	const first = run();
	const t = setInterval(run, ms);
	// Never keep the process alive for a poller.
	(t as unknown as { unref?: () => void }).unref?.();
	runtime.timers.push(t);
	return first;
}

/** The last meta failure that was logged, so a dead HA logs one line, not one per poll. */
let lastMetaFailure: string | null = null;

/**
 * Fetch HA's config (zone, units, language, NWS point). Failure is logged once per
 * distinct message, not fatal; `pollStates` tries again until it has worked.
 */
export async function fetchHaMeta(): Promise<void> {
	try {
		const cfg: HaConfigAnswer = await ha('/api/config');
		applyHaConfig(cfg);
		lastMetaFailure = null;
		const m = getHaMeta();
		console.log(
			`HA ok: tz=${m.tz} locale=${getLocale()} hour12=${getHour12()} metric=${m.isMetric} point=${m.nwsPoint}`
		);
	} catch (err) {
		const msg = (err as Error).message;
		if (lastMetaFailure !== msg) {
			console.error('Could not reach HA at startup:', msg);
			lastMetaFailure = msg;
		}
	}
}

/**
 * Start every poller. The first round of all of them runs concurrently;
 * `S.ready` turns true when each has settled. Guarded against a double start.
 */
export function startPolling(): Promise<void> {
	if (runtime.started) return Promise.resolve();
	runtime.started = true;
	const firsts = [
		loop(pollStates, 20000, 'states'),
		loop(pollCalendar, 5 * 60000, 'calendar'),
		loop(pollBins, 5 * 60000, 'bins'),
		loop(pollForecast, 15 * 60000, 'forecast'),
		loop(pollHistory, 5 * 60000, 'history'),
		loop(pollNws, 10 * 60000, 'nws')
	];
	return Promise.allSettled(firsts).then(() => {
		S.ready = true;
		// One more frame so a client that connected mid-round sees the final state.
		broadcast();
		// New in 3: start the LLM recomposition loop after the first good poll round.
		startModelLoop(llmFirstMs(), async () => {
			const r = await runOnce(lastSafetyLines());
			// Push a fresh frame so the tablet recomposes without waiting for the next states poll.
			if (r.ok || r.error) broadcast();
			return r;
		});
	});
}

/** The safety lines last computed, for the model loop's next run. */
function lastSafetyLines(): string[] {
	return safetyFromState();
}

/** Test seam: the first delay is `SIDEBOARD_LLM_FIRST_MS` when set. */
export function llmFirstMs(): number {
	const n = Number(process.env.SIDEBOARD_LLM_FIRST_MS);
	return Number.isInteger(n) && n > 0 ? n : 2000;
}

/** Stop every poller and forget the start guard. */
export function stopPolling(): void {
	runtime.stop();
	stopModelLoop();
}

/**
 * Start the whole backend once: config, HA auth, HA meta, polling. Does not
 * wait for the first round: callers serve the board straight away and the
 * viewmodel is complete (but `haOk` false) until polls land.
 */
export function startBackend(): Promise<void> {
	if (g[KEY] && g[KEY] !== runtime) g[KEY]!.stop();
	g[KEY] = runtime;
	if (runtime.starting) return runtime.starting;
	logClockMode();
	loadConfig();
	resolveLocale(null);
	initHa();
	runtime.starting = (async () => {
		if (haConfigured()) await fetchHaMeta();
		await startPolling();
	})();
	return runtime.starting;
}
