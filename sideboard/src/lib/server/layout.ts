/**
 * The `layout` viewmodel key: every value the screens paint, formatted on the
 * server (guardrail 18). The 1.x client built these strings in `renderMorning`,
 * `renderEvening` and `renderNight`; the code here is that formatting moved
 * over, so the screens read the same as in 1.x.
 *
 * `tierPaint` and `actNowPaint` are pure and are used both for the live
 * viewmodel and for the demo overlay.
 */

import { now } from '#lib/server/clock.ts';
import { editorSettings, getConfig } from '#lib/server/config.ts';
import { getLocale } from '#lib/server/i18n.ts';
import { ent, getHaLink } from '#lib/server/state.ts';
import { adviceSentence, binsLine, eveningPrep, nightCondition, outsideTemp } from '#lib/server/derive.ts';
import { liveHeldPick } from '#lib/server/editor/memory.ts';
import { NOTABLE_LABEL, editorLang } from '#lib/server/editor/strings.ts';
import { iconPath } from '#lib/server/icons.ts';
import { paintSentences, paintStrings } from '#lib/server/paint-strings.ts';
import { fmtDateLine, zonedParts } from '#lib/server/time.ts';
import type {
	ActNowPaint,
	AgendaItem,
	Ambient,
	AmbientPaint,
	EveningPaint,
	Layout,
	LegacyViewmodel,
	MorningPaint,
	Notable,
	PaintRow,
	MarketQuote,
	TierItem,
	TierPaint,
	Tiers
} from '#lib/types.ts';

const DASH = '—';
const NBSP = '\u00a0';

/** Thresholds of the size classes (characters). */
const EMERGENCY_LONG = 26;
const EMERGENCY_XLONG = 40;
const EMERGENCY_MAX_ROWS = 8;
const ACT_NOW_LONG = 30;
const ACT_NOW_XLONG = 46;
/** The overnight headline: '' up to 18 characters, 'long' up to 38, 'xlong' beyond. */
const OVERNIGHT_MAX = 18;
const OVERNIGHT_LONG_MAX = 38;

/** The 1.x pattern for a weather warning that highlights the temperature tile. */
const TEMP_WARNING = /freeze|frost|cold|winter|heat/i;

const longest = (texts: string[]): number => texts.reduce((m, t) => Math.max(m, [...t].length), 0);

/** Outdoor AQI as a rounded integer, or null when there is no reading. */
function aqiOut(): number | null {
	const id = getConfig().entities.outdoorAqi;
	if (!id) return null;
	const st = ent(id);
	const v = st ? Number(st.state) : NaN;
	return Number.isFinite(v) ? Math.round(v) : null;
}

/** Up to five quotes, formatted for the evening strip. Skips entities that are missing or not numeric. */
function marketQuotes(): MarketQuote[] {
	const ids = getConfig().entities.marketEntities;
	const out: MarketQuote[] = [];
	if (ids.length === 0) return out;
	const nf = new Intl.NumberFormat(getLocale(), { maximumFractionDigits: 2 });
	for (const id of ids) {
		const st = ent(id);
		if (!st) continue;
		const v = Number(st.state);
		if (!Number.isFinite(v)) continue;
		const rawName = typeof st.attributes?.friendly_name === 'string' ? st.attributes.friendly_name : (id.split('.').pop() ?? id);
		const name = rawName.replace(/,?\s+(Inc|Corp|Co|LLC)\.?$/i, '').trim();
		const pct = Number(st.attributes?.regularMarketChangePercent);
		out.push({
			name,
			value: nf.format(v),
			change: Number.isFinite(pct) ? `${pct >= 0 ? '+' : ''}${pct.toFixed(1)}%` : null
		});
		if (out.length >= 5) break;
	}
	return out;
}

/** Size classes for the emergency layer: `rows-N` (N capped at 8) plus `long` or `xlong`. */
export function tierPaint(items: Pick<TierItem, 'text'>[]): TierPaint {
	const n = Math.min(items.length, EMERGENCY_MAX_ROWS);
	const len = longest(items.map((i) => i.text));
	const size = len > EMERGENCY_XLONG ? ' xlong' : len > EMERGENCY_LONG ? ' long' : '';
	return { classes: `rows-${n}${size}` };
}

/**
 * The Act now hero: the first `maxAlerts` items, a ready "+N more" line when
 * some were left out, and the size classes. `moreTpl` is the `moreAlertsTpl`
 * string with its `{n}` slot.
 */
export function actNowPaint(
	items: Pick<TierItem, 'id' | 'text'>[],
	maxAlerts: number,
	moreTpl: string
): ActNowPaint {
	// Below one line, or not a number, is 3 (as 1.x read it): at 0 the hero would show only "+N more".
	const max = Number.isFinite(maxAlerts) && maxAlerts >= 1 ? Math.floor(maxAlerts) : 3;
	const shown = items.slice(0, max);
	const left = items.length - shown.length;
	const lines = shown.map((i) => ({ id: i.id, text: i.text }));
	const more = left > 0 ? moreTpl.replace('{n}', String(left)) : null;
	const len = longest(lines.map((l) => l.text));
	const size = len > ACT_NOW_XLONG ? ' xlong' : len > ACT_NOW_LONG ? ' long' : '';
	const rows = lines.length + (more ? 1 : 0);
	return { lines, more, classes: `rows-${rows}${size}`, rows, longest: len };
}

/** The offline hero the client paints when it loses the server (D16): one ready line. */
export function offlinePaint(): ActNowPaint {
	return actNowPaint([{ id: 'board_offline', text: paintStrings().offlineLine }], 1, '');
}

/** The 1.x `fmtTotal`: whole numbers when large, one decimal when small, a dash when unknown. */
export function fmtTotal(v: number | null | undefined): string {
	if (v == null) return DASH;
	return v >= 100 ? String(Math.round(v)) : v.toFixed(1);
}

/** The 1.x `fmtHourShort`: "12A", "1P" in 12 hour mode, "00", "13" in 24 hour mode. */
export function fmtHourShort(h: number, hour12: boolean): string {
	if (!hour12) return String(h).padStart(2, '0');
	const twelve = h % 12 === 0 ? 12 : h % 12;
	return `${twelve}${h < 12 ? 'A' : 'P'}`;
}

/**
 * The 1.x `barsHtml` math: values from hour 0 up to `upToHour`, null as 0,
 * percent of the largest, floor of 6, integers. An empty series gives no bars.
 */
export function barPercents(hours: (number | null)[] | null | undefined, upToHour: number): number[] {
	const vals = (hours ?? []).slice(0, upToHour + 1).map((v) => v ?? 0);
	const max = Math.max(...vals, 0.001);
	return vals.map((v) => Math.max(6, Math.round((v / max) * 100)));
}

/** Agenda rows ready to paint: the literal 1.x `'all day'` becomes the localised word. */
export function paintRows(agenda: AgendaItem[] | null | undefined, allDayWord: string): PaintRow[] {
	return (agenda ?? []).map((r) =>
		r.time === 'all day'
			? { time: allDayWord, name: r.name, allDay: true }
			: { time: r.time, name: r.name, allDay: false }
	);
}

const deg = (v: number | null | undefined): string => (v != null ? `${v}°` : DASH);

/** Rail parts after the clock on the morning and ambient screens: sunrise and sunset. */
function sunParts(vm: LegacyViewmodel): string[] {
	const S = vm.strings;
	const out: string[] = [];
	if (vm.rail.sunrise) out.push(`${S.sunrise} ${vm.rail.sunrise}`);
	if (vm.rail.sunset) out.push(`${S.sunset} ${vm.rail.sunset}`);
	return out;
}

function morningPaint(vm: LegacyViewmodel, tiers: Tiers, hour: number, out: number | null): MorningPaint {
	const S = vm.strings;
	const m = vm.morning;
	const sentences = paintSentences();
	const kinds = new Set(tiers.actNow.map((i) => i.kind));
	// 1.x highlighted the tile for a freeze, frost, cold, winter or heat warning (`alerts()` in derive.ts).
	const coldOrHeat = tiers.actNow.some((i) => i.kind === 'weather_warning' && TEMP_WARNING.test(i.text));
	return {
		powerBars: barPercents(m.power.hours, hour),
		powerTotal: fmtTotal(m.power.total),
		powerNow: m.power.nowKw != null ? `${S.now} ${m.power.nowKw.toFixed(1)} KW` : null,
		axisStart: fmtHourShort(0, vm.hour12),
		commuteIconPath: m.commute ? iconPath(m.commute.icon) : null,
		tempAlerting: kinds.has('temp_low') || coldOrHeat,
		aqiAlerting: kinds.has('aqi'),
		tempOut: deg(out),
		tempIn: deg(m.temperature.in),
		aqiOut: m.aqi.out != null ? String(Math.round(m.aqi.out)) : DASH,
		aqiIn: m.aqi.in != null ? String(Math.round(m.aqi.in)) : DASH,
		rainProb: m.rain.prob != null ? `${m.rain.prob}%` : DASH,
		rainCaption: m.rain.peak ? `${S.peaks} ${m.rain.peak}` : S.chanceOfRain,
		railParts: sunParts(vm),
		agenda: paintRows(m.agenda, S.allDay),
		advice: adviceSentence(sentences, out),
		bins: binsLine(sentences)
	};
}

function eveningPaint(vm: LegacyViewmodel, hour: number, out: number | null): EveningPaint {
	const S = vm.strings;
	const e = vm.evening;
	const rail: string[] = [];
	if (vm.rail.tempIn != null) rail.push(`${vm.rail.tempIn}° ${S.railIn}`);
	if (out != null) rail.push(`${out}° ${S.railOut}`);
	const aqi = aqiOut();
	if (aqi != null) rail.push(`AQI ${aqi}`);
	const markets = marketQuotes();
	const len = [...(e.overnight.main || DASH)].length;
	return {
		powerBars: barPercents(e.power.hours, hour),
		waterBars: barPercents(e.water.hours, hour),
		powerTotal: fmtTotal(e.power.total),
		waterTotal: fmtTotal(e.water.total),
		gasTotal: e.gas != null ? fmtTotal(e.gas.value) : null,
		axisStart: fmtHourShort(0, vm.hour12),
		axisEnd: fmtHourShort(hour, vm.hour12),
		overnightAlerting: e.overnight.alert,
		railParts: rail,
		heading: e.tomorrowName ? `${S.tomorrow} · ${e.tomorrowName}` : S.tomorrow,
		agenda: paintRows(e.agenda, S.allDay),
		overnightSize: len > OVERNIGHT_LONG_MAX ? 'xlong' : len > OVERNIGHT_MAX ? 'long' : '',
		prep: eveningPrep(paintSentences()),
		...(markets.length > 0
			? { markets, marketsLabel: paintStrings().marketsLabel }
			: {})
	};
}

function nightTempsLine(vm: LegacyViewmodel, tempOut: number | null): string {
	const S = vm.strings;
	const { tempIn } = vm.night;
	const aqi = aqiOut();
	const inside = tempIn != null ? `${tempIn}° ${S.insideWord}` : '';
	const outside = tempOut != null ? `${tempOut}° ${S.outsideWord}` : '';
	const tail = aqi != null ? `${NBSP}·${NBSP}AQI ${aqi}` : '';
	return inside + (tempIn != null && tempOut != null ? `${NBSP}·${NBSP}` : '') + outside + tail;
}

function ambientPaint(vm: LegacyViewmodel, a: Ambient): AmbientPaint {
	const P = paintStrings();
	const temp = deg(a.tempOut);
	return {
		temp,
		tempSize: [...temp].length > 3 ? 'wide' : '',
		wind: a.windSpeed != null ? `${a.windSpeed} ${a.windUnit}` : DASH,
		windLabel: P.windLabel,
		humidity: a.humidity != null ? `${a.humidity}%` : DASH,
		humidityLabel: P.humidityLabel,
		inside: a.tempIn != null ? `${a.tempIn}° ${vm.strings.inside}` : null,
		condition: a.condition,
		nextLabel: P.nextLabel,
		next: a.next ? a.next.text : null,
		railParts: (() => {
			const parts = sunParts(vm);
			const aqi = aqiOut();
			if (aqi != null) parts.push(`AQI ${aqi}`);
			return parts;
		})()
	};
}

/**
 * The editor's one line, or null. Set only when the mode is `live`, the last valid pick has not expired,
 * Home Assistant is answering and no Emergency is showing. In `shadow` and `off` it is always null.
 * Plain code: the model's part ended when its answer was checked.
 */
export function notableLine(tiers: Pick<Tiers, 'emergency'>): Notable | null {
	if (editorSettings().mode !== 'live') return null;
	if (tiers.emergency.length > 0) return null;
	if (getHaLink().offline) return null;
	const pick = liveHeldPick();
	if (!pick) return null;
	return { label: NOTABLE_LABEL[editorLang()], text: pick.text, kind: pick.kind, until: pick.until };
}

/** Build the whole `layout` key from the 1.x keys, the ambient values and the tiers. */
export function buildLayout(vm: LegacyViewmodel, ambient: Ambient, tiers: Tiers): Layout {
	const hour = zonedParts(now()).h;
	// D17: the sensor first, then the station, then the forecast entity. The 1.x keys keep their own source.
	const raw = outsideTemp();
	const out = raw === null ? null : Math.round(raw);
	return {
		compact: 0,
		classes: 'screen',
		uiScale: getConfig().uiScale,
		dateLine: fmtDateLine(now()),
		morning: morningPaint(vm, tiers, hour, out),
		evening: eveningPaint(vm, hour, out),
		night: { tempsLine: nightTempsLine(vm, out), condition: nightCondition(paintSentences()) },
		ambient: ambientPaint(vm, ambient),
		emergency: tierPaint(tiers.emergency),
		actNow: actNowPaint(tiers.actNow, vm.maxAlerts, vm.strings.moreAlertsTpl),
		offline: offlinePaint(),
		notable: notableLine(tiers)
	};
}

/** A complete layout with nothing to show, for the fallback viewmodel. */
export function emptyLayout(): Layout {
	const P = paintStrings();
	return {
		compact: 0,
		classes: 'screen',
		uiScale: getConfig().uiScale,
		dateLine: fmtDateLine(now()),
		morning: {
			powerBars: [],
			powerTotal: DASH,
			powerNow: null,
			axisStart: '',
			commuteIconPath: null,
			tempAlerting: false,
			aqiAlerting: false,
			tempOut: DASH,
			tempIn: DASH,
			aqiOut: DASH,
			aqiIn: DASH,
			rainProb: DASH,
			rainCaption: '',
			railParts: [],
			agenda: [],
			advice: '',
			bins: null
		},
		evening: {
			powerBars: [],
			waterBars: [],
			powerTotal: DASH,
			waterTotal: DASH,
			gasTotal: null,
			axisStart: '',
			axisEnd: '',
			overnightAlerting: false,
			railParts: [],
			heading: '',
			agenda: [],
			overnightSize: '',
			prep: null
		},
		night: { tempsLine: '', condition: null },
		ambient: {
			temp: DASH,
			tempSize: '',
			wind: DASH,
			windLabel: P.windLabel,
			humidity: DASH,
			humidityLabel: P.humidityLabel,
			inside: null,
			condition: null,
			nextLabel: P.nextLabel,
			next: null,
			railParts: []
		},
		emergency: { classes: 'rows-0' },
		actNow: { lines: [], more: null, classes: 'rows-0', rows: 0, longest: 0 },
		offline: offlinePaint(),
		notable: null
	};
}
