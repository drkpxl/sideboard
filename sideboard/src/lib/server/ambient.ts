/**
 * The `ambient` viewmodel key (D6): outside temperature, humidity and wind,
 * the inside temperature, the condition word and the next calendar event.
 *
 * Each of `tempOut`, `humidity` and `windSpeed` falls back on its own: the
 * `outdoor*` sensor entity when set and numeric, else the `outdoorWeather`
 * entity attributes, else the `weather` entity attributes, else null.
 */

import { now } from '#lib/server/clock.ts';
import { getConfig } from '#lib/server/config.ts';
import { conditionWord, entNum, numeric, timedEvents } from '#lib/server/derive.ts';
import { getHour12 } from '#lib/server/i18n.ts';
import { paintStrings } from '#lib/server/paint-strings.ts';
import { ent, getCalToday, getCalTomorrow, getHaMeta } from '#lib/server/state.ts';
import { fmtClock, zonedParts } from '#lib/server/time.ts';
import type { Ambient, AmbientNext, HaState } from '#lib/types.ts';

type Attrs = Record<string, unknown>;

const DEAD = ['unavailable', 'unknown', ''];

const attrsOf = (e: HaState | null): Attrs => (e?.attributes as Attrs | undefined) ?? {};
const isLive = (e: HaState | null): e is HaState => !!e && !DEAD.includes(e.state ?? '');
const round = (v: number | null): number | null => (v === null ? null : Math.round(v));

/** The unit a sensor or weather entity names for its wind value, or '' when it names none. */
function unitText(v: unknown): string {
	return typeof v === 'string' ? v.trim() : '';
}

interface Picked {
	value: number | null;
	/** Unit named by the source, '' when the source names none or there is no source. */
	unit: string;
}

/**
 * One value from its sensor, then the station entity, then the forecast entity.
 * `attr` is the weather attribute name and `unitAttr` the weather attribute that
 * carries its unit (wind only).
 */
function pick(sensorId: string | null, attr: string, unitAttr?: string): Picked {
	const C = getConfig().entities;
	if (sensorId) {
		const s = ent(sensorId);
		const v = isLive(s) ? numeric(s.state) : null;
		if (v !== null) return { value: v, unit: unitText(attrsOf(s).unit_of_measurement) };
	}
	for (const id of [C.outdoorWeather, C.weather]) {
		const e = ent(id);
		if (!isLive(e)) continue;
		const v = numeric(attrsOf(e)[attr]);
		if (v !== null) return { value: v, unit: unitAttr ? unitText(attrsOf(e)[unitAttr]) : '' };
	}
	return { value: null, unit: '' };
}

/** The localised condition word: the station entity, then the forecast entity. Null when neither says. */
function conditionNow(): string | null {
	const C = getConfig().entities;
	for (const id of [C.outdoorWeather, C.weather]) {
		const e = ent(id);
		if (isLive(e)) return conditionWord(e.state);
	}
	return null;
}

/** "3:30 PM" in 12 hour mode, "15:30" in 24 hour mode. */
export function clockWithMeridiem(d: Date): string {
	const mer = getHour12() ? (zonedParts(d).h >= 12 ? ' PM' : ' AM') : '';
	return fmtClock(d) + mer;
}

/**
 * The next timed event that starts after now, from today's list and then
 * tomorrow's. All-day events are skipped. `text` is one ready line: the clock,
 * a middle dot, the name; an event from tomorrow's list gets the tomorrow word in front.
 */
export function nextEvent(): AmbientNext | null {
	const t = now().getTime();
	const upcoming = (list: ReturnType<typeof getCalToday>) =>
		timedEvents(list)
			.filter((e) => e.start.getTime() > t)
			.sort((a, b) => a.start.getTime() - b.start.getTime())[0];
	const today = upcoming(getCalToday());
	const ev = today ?? upcoming(getCalTomorrow());
	if (!ev) return null;
	const line = `${clockWithMeridiem(ev.start)} · ${ev.summary}`;
	return {
		text: today ? line : `${paintStrings().tomorrowWord} ${line}`,
		start: ev.start.toISOString(),
		allDay: false
	};
}

export function buildAmbient(): Ambient {
	const C = getConfig().entities;
	const meta = getHaMeta();
	const temp = pick(C.outdoorTemp, 'temperature');
	const humidity = pick(C.outdoorHumidity, 'humidity');
	const wind = pick(C.outdoorWind, 'wind_speed', 'wind_speed_unit');
	return {
		tempOut: round(temp.value),
		humidity: round(humidity.value),
		windSpeed: round(wind.value),
		windUnit: (wind.value !== null && wind.unit) || meta.windUnit,
		tempUnit: meta.tempUnit,
		tempIn: round(entNum(C.indoorTemp)),
		condition: conditionNow(),
		next: nextEvent()
	};
}

/** The ambient value with every source missing: null numbers, the HA units. */
export function emptyAmbient(): Ambient {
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
