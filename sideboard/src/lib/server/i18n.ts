/**
 * Localisation. Ported from 1.x `legacy/server.js`: the string tables are
 * byte for byte the 1.x ones (including their em dashes and the literal
 * wording), because the parity test compares `strings` and every sentence.
 * Do not add strings here without changing the parity contract.
 */

import { getConfig } from '#lib/server/config.ts';

// Every user-facing string lives here. Plain-string entries are shipped to the
// frontend as vm.strings; functions are sentence templates used server-side.
const EN = {
  locale: 'en-US',
  // client labels
  nextOut: 'NEXT OUT THE DOOR', firstUpTomorrow: 'FIRST UP TOMORROW', today: 'TODAY',
  thenToday: 'THEN TODAY', takeWithYou: 'TAKE WITH YOU', tomorrow: 'TOMORROW',
  overnight: 'OVERNIGHT', powerToday: 'POWER TODAY', waterToday: 'WATER TODAY',
  gasToday: 'GAS TODAY',
  rainToday: 'RAIN TODAY', temperature: 'TEMPERATURE', airQuality: 'AIR QUALITY',
  outside: 'outside', inside: 'inside', sunrise: 'SUNRISE', sunset: 'SUNSET',
  railIn: 'IN', railOut: 'OUT', allDay: 'ALL DAY', firstUp: 'FIRST UP', now: 'NOW',
  insideWord: 'INSIDE', outsideWord: 'OUTSIDE',
  nothingElse: 'Nothing else today', nothingScheduled: 'Nothing scheduled',
  nothingPlanned: 'Nothing scheduled', chanceOfRain: 'chance of rain', peaks: 'peaks',
  inMinTpl: 'in {m} min', inHmTpl: 'in {h} h {m} min', dataOldTpl: 'data {m} min old',
  conditions: {
    'clear-night': 'Clear', sunny: 'Sunny', partlycloudy: 'Partly cloudy',
    cloudy: 'Cloudy', fog: 'Foggy', rainy: 'Rain', pouring: 'Heavy rain',
    lightning: 'Storms', 'lightning-rainy': 'Storms', hail: 'Hail',
    snowy: 'Snow', 'snowy-rainy': 'Wintry mix', windy: 'Windy',
    'windy-variant': 'Windy', exceptional: 'Severe',
  },
  kinds: { trash: 'trash', recycling: 'recycling', compost: 'compost', bins: 'bins' },
  kindJoin: ' & ',
  // server sentence templates
  adviceFreezing: (t: number) => `Big coat — it's ${t}° out.`,
  adviceCold: (t: number) => `Warm coat — it's ${t}° out.`,
  adviceCool: (t: number) => `Jacket — it's ${t}° out.`,
  adviceMildHi: (t: number, hi: number) => `Light layer — ${t}° now, high of ${hi}°.`,
  adviceMild: (t: number) => `Light layer — ${t}° out.`,
  adviceHot: (hi: number) => `It's warm — heading to ${hi}°.`,
  adviceWarm: (t: number) => `No jacket needed — ${t}° out.`,
  umbrellaNow: () => 'Umbrella — raining now.',
  umbrellaFrom: (h: string) => `Umbrella too, rain from ${h}.`,
  umbrellaLikely: () => 'Umbrella too — rain likely.',
  binsTonight: (kinds: string) => `Bins out tonight — ${kinds}`,
  binsGoOut: () => 'Bins go out tonight.',
  rainTomorrow: () => 'Rain tomorrow — umbrellas by the door.',
  overnightLow: (cond: string, low: number) => `${cond}, low ${low}°`,
  windowsOpen: 'windows can stay open', windowsClose: 'close the windows',
  coldNight: 'cold night', warmNight: 'warm night',
  pctRain: (p: number) => `${p}% rain`, uv: (u: number) => `UV ${u}`,
  nightStorms: 'Storms passing through', nightRain: 'Rain', nightSnow: 'Snow',
  nightUntil: (verb: string, h: string) => `${verb} until ${h}`,
  nightLater: (verb: string) => `${verb} later tonight`,
  nightWindy: (g: number) => `Windy — gusts to ${g}`,
  waterLeak: (name: string) => `Water leak — ${name}`,
  aqiAlert: (label: string, aqi: number) => `Air quality ${label} — AQI ${aqi}`,
  aqiPoor: 'poor', aqiUnhealthy: 'unhealthy', aqiVeryUnhealthy: 'very unhealthy',
  alertUntil: (text: string, time: string) => `${text} until ${time}`,
  coAlert: (name: string, ppm: number) => `Carbon monoxide — ${name} ${ppm} ppm`,
  radonAlert: (v: string) => `Radon elevated — ${v} pCi/L`,
  // client labels
  moreAlertsTpl: '+{n} more', latestBird: 'LATEST BIRD', beforeBed: 'BEFORE BED',
  // closure + commute sentences
  allClosed: () => 'All doors closed',
  openList: (names: string) => `${names} still open`,
  stillOpen: (names: string) => `Still open — ${names}.`,
  commuteTo: (min: number, name: string) => `${min} min to ${name}`,
};

export type Lang = typeof EN;

const ES: Lang = {
  locale: 'es-MX',
  nextOut: 'PRÓXIMA SALIDA', firstUpTomorrow: 'PRIMERO MAÑANA', today: 'HOY',
  thenToday: 'LUEGO HOY', takeWithYou: 'LLEVA CONTIGO', tomorrow: 'MAÑANA',
  overnight: 'ESTA NOCHE', powerToday: 'ENERGÍA HOY', waterToday: 'AGUA HOY',
  gasToday: 'GAS HOY',
  rainToday: 'LLUVIA HOY', temperature: 'TEMPERATURA', airQuality: 'CALIDAD DEL AIRE',
  outside: 'afuera', inside: 'adentro', sunrise: 'AMANECER', sunset: 'ATARDECER',
  railIn: 'INT', railOut: 'EXT', allDay: 'TODO EL DÍA', firstUp: 'PRIMERO', now: 'AHORA',
  insideWord: 'ADENTRO', outsideWord: 'AFUERA',
  nothingElse: 'Nada más hoy', nothingScheduled: 'Nada agendado',
  nothingPlanned: 'Nada agendado', chanceOfRain: 'prob. de lluvia', peaks: 'máx',
  inMinTpl: 'en {m} min', inHmTpl: 'en {h} h {m} min', dataOldTpl: 'datos de hace {m} min',
  conditions: {
    'clear-night': 'Despejado', sunny: 'Soleado', partlycloudy: 'Parcialmente nublado',
    cloudy: 'Nublado', fog: 'Niebla', rainy: 'Lluvia', pouring: 'Lluvia fuerte',
    lightning: 'Tormentas', 'lightning-rainy': 'Tormentas', hail: 'Granizo',
    snowy: 'Nieve', 'snowy-rainy': 'Aguanieve', windy: 'Viento',
    'windy-variant': 'Viento', exceptional: 'Severo',
  },
  kinds: { trash: 'basura', recycling: 'reciclaje', compost: 'composta', bins: 'botes' },
  kindJoin: ' y ',
  adviceFreezing: (t: number) => `Abrigo grueso — hace ${t}° afuera.`,
  adviceCold: (t: number) => `Abrigo — hace ${t}° afuera.`,
  adviceCool: (t: number) => `Chamarra — hace ${t}° afuera.`,
  adviceMildHi: (t: number, hi: number) => `Capa ligera — ${t}° ahora, máxima de ${hi}°.`,
  adviceMild: (t: number) => `Capa ligera — ${t}° afuera.`,
  adviceHot: (hi: number) => `Hará calor — llegando a ${hi}°.`,
  adviceWarm: (t: number) => `Sin chamarra — ${t}° afuera.`,
  umbrellaNow: () => 'Paraguas — está lloviendo.',
  umbrellaFrom: (h: string) => `Paraguas también — lluvia desde las ${h}.`,
  umbrellaLikely: () => 'Paraguas también — probable lluvia.',
  binsTonight: (kinds: string) => `Sacar esta noche — ${kinds}`,
  binsGoOut: () => 'La basura sale esta noche.',
  rainTomorrow: () => 'Lluvia mañana — paraguas junto a la puerta.',
  overnightLow: (cond: string, low: number) => `${cond}, mínima ${low}°`,
  windowsOpen: 'las ventanas pueden quedar abiertas', windowsClose: 'cierra las ventanas',
  coldNight: 'noche fría', warmNight: 'noche cálida',
  pctRain: (p: number) => `${p}% lluvia`, uv: (u: number) => `UV ${u}`,
  nightStorms: 'Tormentas', nightRain: 'Lluvia', nightSnow: 'Nieve',
  nightUntil: (verb: string, h: string) => `${verb} hasta las ${h}`,
  nightLater: (verb: string) => `${verb} más tarde`,
  nightWindy: (g: number) => `Viento — ráfagas de ${g}`,
  waterLeak: (name: string) => `Fuga de agua — ${name}`,
  aqiAlert: (label: string, aqi: number) => `Calidad del aire ${label} — AQI ${aqi}`,
  aqiPoor: 'mala', aqiUnhealthy: 'dañina', aqiVeryUnhealthy: 'muy dañina',
  alertUntil: (text: string, time: string) => `${text} hasta ${time}`,
  coAlert: (name: string, ppm: number) => `Monóxido de carbono — ${name} ${ppm} ppm`,
  radonAlert: (v: string) => `Radón elevado — ${v} pCi/L`,
  moreAlertsTpl: '+{n} más', latestBird: 'ÚLTIMA AVE', beforeBed: 'ANTES DE DORMIR',
  allClosed: () => 'Todas las puertas cerradas',
  openList: (names: string) => `${names} sin cerrar`,
  stillOpen: (names: string) => `Sigue abierto — ${names}.`,
  commuteTo: (min: number, name: string) => `${min} min a ${name}`,
};

export const LANG: Record<string, Lang> = { en: EN, es: ES };

// Language, locale, clock style, and units all come from HA's own config at
// startup unless the add-on options override them: no assumptions baked in.
let L: Lang = EN;
let LOCALE = 'en-US';
let HOUR12 = true;
let CLIENT_STRINGS: Record<string, string> = {};
let resolved = false;

/**
 * Pick the string table, locale tag, 12/24 hour style and client strings.
 * `haLanguage` is HA's own `language`; `config.language` wins when set.
 * `cfg` is a seam for tests: it defaults to the loaded config.
 */
export function resolveLocale(
	haLanguage: string | null | undefined,
	cfg: { language: string | null; timeFormat: string } = getConfig()
): void {
	const requested = (cfg.language || haLanguage || 'en').toLowerCase();
	const short = requested.split(/[-_]/)[0];
	const own = (k: string): Lang | undefined => (Object.hasOwn(LANG, k) ? LANG[k] : undefined);
	L = own(requested) || own(short) || LANG.en;
	// Use the full tag for date formatting even when we lack a string table
	// for it: day and month names still come out right via Intl. A tag Intl
	// rejects (`en-`, `-`, `1-2`) falls back to the table's own locale.
	LOCALE = requested.includes('-') ? requested : L.locale || 'en-US';
	try {
		Intl.getCanonicalLocales(LOCALE);
	} catch {
		LOCALE = L.locale || 'en-US';
	}
	if (cfg.timeFormat === '12') HOUR12 = true;
	else if (cfg.timeFormat === '24') HOUR12 = false;
	else {
		try {
			HOUR12 = new Intl.DateTimeFormat(LOCALE, { hour: 'numeric' }).resolvedOptions().hour12 ?? true;
		} catch {
			HOUR12 = true;
		}
	}
	CLIENT_STRINGS = Object.fromEntries(
		Object.entries(L).filter(([, v]) => typeof v === 'string')
	) as Record<string, string>;
	resolved = true;
}

function ensure(): void {
	if (!resolved) resolveLocale(null);
}

/** Forget the resolved locale (tests). The next getter resolves from the config again. */
export function resetLocale(): void {
	L = EN;
	LOCALE = 'en-US';
	HOUR12 = true;
	CLIENT_STRINGS = {};
	resolved = false;
}

export function getLang(): Lang {
	ensure();
	return L;
}
export function getLocale(): string {
	ensure();
	return LOCALE;
}
export function getHour12(): boolean {
	ensure();
	return HOUR12;
}
/** The plain-string entries of the language table, as 1.x `CLIENT_STRINGS`. */
export function getClientStrings(): Record<string, string> {
	ensure();
	return CLIENT_STRINGS;
}
