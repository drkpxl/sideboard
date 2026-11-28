/**
 * Strings that are new in Sideboard 2, English and Spanish, in their own table.
 *
 * They are NOT in the `LANG` tables of `i18n.ts`: the parity test compares the
 * viewmodel `strings` with 1.x key for key, so a new key there would break it.
 * Same keys in both tables (a unit test checks it) and no dashes of any kind.
 */

import { getLang } from '#lib/server/i18n.ts';

export interface PaintStrings {
	/** Ambient screen label over the wind value. */
	windLabel: string;
	/** Ambient screen label over the humidity value. */
	humidityLabel: string;
	/** Ambient screen label over the next event line. */
	nextLabel: string;
	/** Goes in front of the next event line when the event is tomorrow. */
	tomorrowWord: string;
}

export const PAINT_STRINGS: { en: PaintStrings; es: PaintStrings } = {
	en: {
		windLabel: 'WIND',
		humidityLabel: 'HUMIDITY',
		nextLabel: 'NEXT',
		tomorrowWord: 'Tomorrow'
	},
	es: {
		windLabel: 'VIENTO',
		humidityLabel: 'HUMEDAD',
		nextLabel: 'PRÓXIMO',
		tomorrowWord: 'Mañana'
	}
};

/** The table for the resolved language (the one the 1.x strings use). Unknown languages give English. */
export function paintStrings(): PaintStrings {
	const primary = String(getLang().locale).toLowerCase().split(/[-_]/)[0];
	return primary === 'es' ? PAINT_STRINGS.es : PAINT_STRINGS.en;
}
