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
import { conditionWord, entNum, isLive, outsideTemp, pickOutside, timedEvents } from '#lib/server/derive.ts';
import { getHour12 } from '#lib/server/i18n.ts';
import { paintStrings } from '#lib/server/paint-strings.ts';
import { ent, getCalToday, getCalTomorrow, getHaMeta } from '#lib/server/state.ts';
import { fmtClock, zonedParts } from '#lib/server/time.ts';
import type { Ambient, AmbientNext } from '#lib/types.ts';

const round = (v: number | null): number | null => (v === null ? null : Math.round(v));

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
	// An event with no name paints the clock alone, with no trailing separator.
	const name = ev.summary.trim();
	const line = name ? `${clockWithMeridiem(ev.start)} · ${name}` : clockWithMeridiem(ev.start);
	return {
		text: today ? line : `${paintStrings().tomorrowWord} ${line}`,
		start: ev.start.toISOString(),
		allDay: false
	};
}

export function buildAmbient(): Ambient {
	const C = getConfig().entities;
	const meta = getHaMeta();
	const temp = outsideTemp();
	const humidity = pickOutside(C.outdoorHumidity, 'humidity');
	const wind = pickOutside(C.outdoorWind, 'wind_speed', 'wind_speed_unit');
	return {
		tempOut: round(temp),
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
