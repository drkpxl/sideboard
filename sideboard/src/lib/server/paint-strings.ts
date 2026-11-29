/**
 * Strings that are new in Sideboard 2, English and Spanish, in their own table.
 *
 * They are NOT in the `LANG` tables of `i18n.ts`: the parity test compares the
 * viewmodel `strings` with 1.x key for key, so a new key there would break it.
 * Same keys in both tables (a unit test checks it) and no dashes of any kind.
 */

import { getLang, type Lang } from '#lib/server/i18n.ts';
import { laLas } from '#lib/server/tiers/strings.ts';

export interface PaintStrings {
	/** Ambient screen label over the wind value. */
	windLabel: string;
	/** Ambient screen label over the humidity value. */
	humidityLabel: string;
	/** Ambient screen label over the next event line. */
	nextLabel: string;
	/** Goes in front of the next event line when the event is tomorrow. */
	tomorrowWord: string;
	/** The one line of the offline hero, painted when the tablet has lost the Sideboard server (D16). */
	offlineLine: string;
	/** Label over the evening markets strip. */
	marketsLabel: string;
}

export const PAINT_STRINGS: { en: PaintStrings; es: PaintStrings } = {
	en: {
		windLabel: 'WIND',
		humidityLabel: 'HUMIDITY',
		nextLabel: 'NEXT',
		tomorrowWord: 'Tomorrow',
		offlineLine: 'No connection to the Sideboard server',
		marketsLabel: 'MARKETS'
	},
	es: {
		windLabel: 'VIENTO',
		humidityLabel: 'HUMEDAD',
		nextLabel: 'PRÓXIMO',
		tomorrowWord: 'Mañana',
		offlineLine: 'Sin conexión con el servidor de Sideboard',
		marketsLabel: 'MERCADOS'
	}
};

/** The table for the resolved language (the one the 1.x strings use). Unknown languages give English. */
export function paintStrings(): PaintStrings {
	const primary = String(getLang().locale).toLowerCase().split(/[-_]/)[0];
	return primary === 'es' ? PAINT_STRINGS.es : PAINT_STRINGS.en;
}


// ---------------------------------------------------------------------------
// Sentence templates for the v2 screens (D18)
// ---------------------------------------------------------------------------

/** The dash-free sentence templates that can reach `layout.morning.advice`, `.bins`, `layout.evening.prep` and `layout.night.condition`. */
export interface PaintSentences {
	adviceFreezing: (t: number) => string;
	adviceCold: (t: number) => string;
	adviceCool: (t: number) => string;
	adviceMildHi: (t: number, hi: number) => string;
	adviceMild: (t: number) => string;
	adviceHot: (hi: number) => string;
	adviceWarm: (t: number) => string;
	umbrellaNow: () => string;
	umbrellaFrom: (h: string) => string;
	umbrellaLikely: () => string;
	binsTonight: (kinds: string) => string;
	binsGoOut: () => string;
	rainTomorrow: () => string;
	stillOpen: (names: string) => string;
	nightStorms: string;
	nightRain: string;
	nightSnow: string;
	nightUntil: (verb: string, h: string) => string;
	nightLater: (verb: string) => string;
	nightWindy: (g: number) => string;
}

/**
 * The templates the helpers in `derive.ts` read: the 1.x ones, or the v2 ones
 * from `PAINT_SENTENCES`. The helpers also read `kinds` and `kindJoin`, which
 * the v2 table takes from the 1.x table (no dashes there).
 */
export type Sentences = Pick<Lang, keyof PaintSentences | 'kinds' | 'kindJoin'>;

export const PAINT_SENTENCES: { en: PaintSentences; es: PaintSentences } = {
	en: {
		adviceFreezing: (t) => `Big coat: it's ${t}° out.`,
		adviceCold: (t) => `Warm coat: it's ${t}° out.`,
		adviceCool: (t) => `Jacket: it's ${t}° out.`,
		adviceMildHi: (t, hi) => `Light layer: ${t}° now, high of ${hi}°.`,
		adviceMild: (t) => `Light layer: ${t}° out.`,
		adviceHot: (hi) => `It's warm, heading to ${hi}°.`,
		adviceWarm: (t) => `No jacket needed: ${t}° out.`,
		umbrellaNow: () => 'Umbrella: raining now.',
		umbrellaFrom: (h) => `Umbrella too, rain from ${h}.`,
		umbrellaLikely: () => 'Umbrella too: rain likely.',
		binsTonight: (kinds) => `Bins out tonight: ${kinds}`,
		binsGoOut: () => 'Bins go out tonight.',
		rainTomorrow: () => 'Rain tomorrow: umbrellas by the door.',
		stillOpen: (names) => `Still open: ${names}.`,
		nightStorms: 'Storms passing through',
		nightRain: 'Rain',
		nightSnow: 'Snow',
		nightUntil: (verb, h) => `${verb} until ${h}`,
		nightLater: (verb) => `${verb} later tonight`,
		nightWindy: (g) => `Windy, gusts to ${g}`
	},
	es: {
		adviceFreezing: (t) => `Abrigo grueso: hace ${t}° afuera.`,
		adviceCold: (t) => `Abrigo: hace ${t}° afuera.`,
		adviceCool: (t) => `Chamarra: hace ${t}° afuera.`,
		adviceMildHi: (t, hi) => `Capa ligera: ${t}° ahora, máxima de ${hi}°.`,
		adviceMild: (t) => `Capa ligera: ${t}° afuera.`,
		adviceHot: (hi) => `Hará calor, llegando a ${hi}°.`,
		adviceWarm: (t) => `Sin chamarra: ${t}° afuera.`,
		umbrellaNow: () => 'Paraguas: está lloviendo.',
		umbrellaFrom: (h) => `Paraguas también, lluvia desde ${laLas(h)} ${h}.`,
		umbrellaLikely: () => 'Paraguas también: probable lluvia.',
		binsTonight: (kinds) => `Sacar esta noche: ${kinds}`,
		binsGoOut: () => 'La basura sale esta noche.',
		rainTomorrow: () => 'Lluvia mañana: paraguas junto a la puerta.',
		stillOpen: (names) => `Sigue abierto: ${names}.`,
		nightStorms: 'Tormentas',
		nightRain: 'Lluvia',
		nightSnow: 'Nieve',
		nightUntil: (verb, h) => `${verb} hasta ${laLas(h)} ${h}`,
		nightLater: (verb) => `${verb} más tarde`,
		nightWindy: (g) => `Viento, ráfagas de ${g}`
	}
};

/** The v2 sentence table for the resolved language: the dash-free templates over the 1.x `kinds` and `kindJoin`. */
export function paintSentences(): Sentences {
	const L = getLang();
	const primary = String(L.locale).toLowerCase().split(/[-_]/)[0];
	return { kinds: L.kinds, kindJoin: L.kindJoin, ...(primary === 'es' ? PAINT_SENTENCES.es : PAINT_SENTENCES.en) };
}
