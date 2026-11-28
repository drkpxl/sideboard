/**
 * The demo overlay (D11), built on the server for `?emergency=demo`,
 * `?actnow=demo` and `?alert=demo`. Pure with respect to the live board: it
 * reads the config and the language, never the viewmodel, the stream or the
 * poll state, and nothing it builds is stored.
 *
 * Parameter forms (case sensitive, anything else is ignored):
 *   emergency=demo      2 emergency lines (a leak and a CO reading)
 *   emergency=demoN     N lines, 1 to 8 (leak, CO and smoke, mixed place labels)
 *   actnow=demo         2 Act now lines
 *   actnow=demoN        N lines, 1 to 6
 *   alert=demo          the 1.x spelling: 1 Act now line
 *   alert=demoN         the 1.x spelling: N Act now lines, 1 to 6
 * `actnow` wins over `alert` when both are present. A tier that was not asked
 * for is null in the overlay, and the page leaves that tier live.
 */

import { getConfig } from '#lib/server/config.ts';
import { getClientStrings, getHour12, getLang } from '#lib/server/i18n.ts';
import { actNowPaint, tierPaint } from '#lib/server/layout.ts';
import { tierStrings, type TierStrings } from '#lib/server/tiers/index.ts';
import type { ActNowItem, ActNowKind, DemoOverlay, EmergencyItem, EmergencyKind } from '#lib/types.ts';

export const DEMO_EMERGENCY_MAX = 8;
export const DEMO_ACT_NOW_MAX = 6;

/** Invented place labels, short to long, so the size classes get exercised. */
const PLACES = [
	'garage',
	'upstairs',
	'basement utility room',
	'guest bathroom',
	'kitchen',
	'master bedroom closet',
	'laundry',
	'attic crawlspace'
];

/** The same labels in Spanish, in the same order and of similar lengths. */
const PLACES_ES = [
	'garaje',
	'planta alta',
	'cuarto de servicio del sótano',
	'baño de visitas',
	'cocina',
	'clóset de la recámara principal',
	'lavandería',
	'ático'
];

/** The demo place labels in the language of the board. */
function places(): string[] {
	return String(getLang().locale).toLowerCase().startsWith('es') ? PLACES_ES : PLACES;
}

const EMERGENCY_KINDS: EmergencyKind[] = ['leak', 'co', 'smoke'];

/** Act now lines in the order they are taken. */
const ACT_NOW_KINDS: ActNowKind[] = [
	'weather_warning',
	'aqi',
	'sensor_unavailable',
	'temp_low',
	'door_open',
	'radon'
];

/** Parse `demo` or `demoN`: null when the value is not a demo form, else N (null N for plain `demo`). */
function parseDemo(value: string | null): { n: number | null } | null {
	const m = /^demo(\d*)$/.exec(value ?? '');
	if (!m) return null;
	return { n: m[1] === '' ? null : Number(m[1]) };
}

const clamp = (n: number, max: number): number => Math.min(Math.max(n, 1), max);

function emergencyItems(t: TierStrings, count: number): EmergencyItem[] {
	const labels = places();
	return Array.from({ length: count }, (_, i) => {
		const kind = EMERGENCY_KINDS[i % EMERGENCY_KINDS.length];
		const place = labels[i % labels.length];
		const id = `demo:${kind}:${i + 1}`;
		const text =
			kind === 'leak'
				? t.leakDetected(place)
				: kind === 'co'
					? t.coReading(place, 38 + i)
					: t.smokeDetected(place);
		return { id, kind, text, place };
	});
}

function actNowItems(t: TierStrings, count: number): ActNowItem[] {
	const labels = places();
	const clock = getHour12() ? '9:15 PM' : '21:15';
	return Array.from({ length: count }, (_, i) => {
		const kind = ACT_NOW_KINDS[i % ACT_NOW_KINDS.length];
		const place = labels[(i + 2) % labels.length];
		const id = `demo:${kind}:${i + 1}`;
		let text: string;
		switch (kind) {
			case 'weather_warning':
				text = t.warningUntil('Severe Thunderstorm Warning', clock);
				break;
			case 'aqi':
				text = t.aqiHigh(t.aqiBand('unhealthy'), 156);
				break;
			case 'sensor_unavailable':
				text = t.sensorOffline(t.sensorLabel('leak'), place);
				break;
			case 'temp_low':
				text = t.tempLow('49°F');
				break;
			case 'door_open':
				text = t.doorOpen(place);
				break;
			default:
				text = t.radonHigh('6.1');
		}
		return { id, kind, text };
	});
}

/**
 * The overlay for a page load, or null when the URL carries no demo
 * parameter, so the normal page carries nothing extra.
 */
export function demoOverlay(params: URLSearchParams): DemoOverlay | null {
	const emergency = parseDemo(params.get('emergency'));
	const actNowForm = parseDemo(params.get('actnow'));
	const alertForm = actNowForm ? null : parseDemo(params.get('alert'));
	if (!emergency && !actNowForm && !alertForm) return null;

	const t = tierStrings(getLang().locale);
	// `alert=demo` is one line (1.x); `actnow=demo` is two.
	const actNowCount = actNowForm
		? clamp(actNowForm.n ?? 2, DEMO_ACT_NOW_MAX)
		: alertForm
			? clamp(alertForm.n ?? 1, DEMO_ACT_NOW_MAX)
			: 0;

	// Only the tier the URL asked for: the other stays live, so a demo URL never hides a real emergency.
	let emergencyPart: DemoOverlay['emergency'] = null;
	if (emergency) {
		const items = emergencyItems(t, clamp(emergency.n ?? 2, DEMO_EMERGENCY_MAX));
		emergencyPart = { items, paint: tierPaint(items) };
	}
	let actNowPart: DemoOverlay['actNow'] = null;
	if (actNowCount > 0) {
		const items = actNowItems(t, actNowCount);
		actNowPart = {
			items,
			paint: actNowPaint(items, getConfig().maxAlerts, getClientStrings().moreAlertsTpl)
		};
	}
	return { emergency: emergencyPart, actNow: actNowPart };
}
