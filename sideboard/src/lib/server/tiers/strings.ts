/**
 * Tier strings, English and Spanish. Same keys in both tables (the `TierStrings`
 * type enforces it and a unit test checks it at run time). No em dashes or en
 * dashes: colons and commas only.
 *
 * Place labels and entity names are passed through untranslated, so every
 * template is phrased around them ("Fuga detectada: garaje").
 */

/** Which family a safety sensor belongs to. */
export type SensorKind = 'leak' | 'co' | 'smoke';

/** AQI wording bands, as in 1.x: poor from the threshold, unhealthy at 150, very unhealthy at 200. */
export type AqiBand = 'poor' | 'unhealthy' | 'veryUnhealthy';

export interface TierStrings {
	/** "Leak detected: garage" */
	leakDetected(place: string): string;
	/** "Smoke detected: hallway" */
	smokeDetected(place: string): string;
	/** "Carbon monoxide: upstairs" (binary CO sensor) */
	coDetected(place: string): string;
	/** "Carbon monoxide: upstairs, 35 ppm" (numeric CO sensor) */
	coReading(place: string, ppm: number): string;
	/** "Leak sensor", "CO sensor", "Smoke sensor" */
	sensorLabel(kind: SensorKind): string;
	/** "Leak sensor not found: garage" */
	sensorMissing(label: string, name: string): string;
	/** "Leak sensor offline: garage" */
	sensorOffline(label: string, name: string): string;
	/** "CO sensor silent for 30 hours: upstairs" */
	sensorSilent(label: string, span: string, name: string): string;
	/** "30 hours", "1 hour" */
	hours(n: number): string;
	/** "3 days", "1 day" */
	days(n: number): string;
	/** "Severe Thunderstorm Warning until 9:15 PM" */
	warningUntil(event: string, time: string): string;
	/** "Radon elevated: 6.1 pCi/L" (value already has one decimal) */
	radonHigh(value: string): string;
	/** "House is cold: 49°F" (value includes its unit) */
	tempLow(value: string): string;
	/** "Humidity high: 72%" (value includes its unit) */
	humidityHigh(value: string): string;
	/** "poor", "unhealthy", "very unhealthy" */
	aqiBand(band: AqiBand): string;
	/** "Air quality unhealthy: AQI 160" */
	aqiHigh(band: string, aqi: number): string;
	/** "Door open: front door" */
	doorOpen(name: string): string;
	/** "Home Assistant not answering since 1:42 PM" (time is the ready clock text), or without "since" when `time` is null. */
	haOffline(time: string | null): string;
}

/** Spanish "la" for the clock text of the hour 1 ("1:42 PM", "1:05"), "las" for every other ("2:10 PM", "13:42"). */
export const laLas = (time: string): string => (Number.parseInt(time, 10) === 1 ? 'la' : 'las');

const en: TierStrings = {
	leakDetected: (place) => `Leak detected: ${place}`,
	smokeDetected: (place) => `Smoke detected: ${place}`,
	coDetected: (place) => `Carbon monoxide: ${place}`,
	coReading: (place, ppm) => `Carbon monoxide: ${place}, ${ppm} ppm`,
	sensorLabel: (kind) =>
		kind === 'leak' ? 'Leak sensor' : kind === 'co' ? 'CO sensor' : 'Smoke sensor',
	sensorMissing: (label, name) => `${label} not found: ${name}`,
	sensorOffline: (label, name) => `${label} offline: ${name}`,
	sensorSilent: (label, span, name) => `${label} silent for ${span}: ${name}`,
	hours: (n) => `${n} ${n === 1 ? 'hour' : 'hours'}`,
	days: (n) => `${n} ${n === 1 ? 'day' : 'days'}`,
	warningUntil: (event, time) => `${event} until ${time}`,
	radonHigh: (value) => `Radon elevated: ${value} pCi/L`,
	tempLow: (value) => `House is cold: ${value}`,
	humidityHigh: (value) => `Humidity high: ${value}`,
	aqiBand: (band) =>
		band === 'veryUnhealthy' ? 'very unhealthy' : band === 'unhealthy' ? 'unhealthy' : 'poor',
	aqiHigh: (band, aqi) => `Air quality ${band}: AQI ${aqi}`,
	doorOpen: (name) => `Door open: ${name}`,
	haOffline: (time) =>
		time ? `Home Assistant not answering since ${time}` : 'Home Assistant not answering'
};

const es: TierStrings = {
	leakDetected: (place) => `Fuga detectada: ${place}`,
	smokeDetected: (place) => `Humo detectado: ${place}`,
	coDetected: (place) => `Monóxido de carbono: ${place}`,
	coReading: (place, ppm) => `Monóxido de carbono: ${place}, ${ppm} ppm`,
	sensorLabel: (kind) =>
		kind === 'leak' ? 'Sensor de fugas' : kind === 'co' ? 'Sensor de CO' : 'Sensor de humo',
	sensorMissing: (label, name) => `${label} no encontrado: ${name}`,
	sensorOffline: (label, name) => `${label} sin conexión: ${name}`,
	sensorSilent: (label, span, name) => `${label} sin datos desde hace ${span}: ${name}`,
	hours: (n) => `${n} ${n === 1 ? 'hora' : 'horas'}`,
	days: (n) => `${n} ${n === 1 ? 'día' : 'días'}`,
	warningUntil: (event, time) => `${event} hasta ${laLas(time)} ${time}`,
	radonHigh: (value) => `Radón elevado: ${value} pCi/L`,
	tempLow: (value) => `La casa está fría: ${value}`,
	humidityHigh: (value) => `Humedad alta: ${value}`,
	aqiBand: (band) =>
		band === 'veryUnhealthy' ? 'muy dañina' : band === 'unhealthy' ? 'dañina' : 'mala',
	aqiHigh: (band, aqi) => `Calidad del aire ${band}: AQI ${aqi}`,
	doorOpen: (name) => `Puerta abierta: ${name}`,
	haOffline: (time) =>
		time ? `Home Assistant no responde desde ${laLas(time)} ${time}` : 'Home Assistant no responde'
};

export const TIER_STRINGS: { en: TierStrings; es: TierStrings } = { en, es };

/** Pick a table from a language tag such as 'en', 'es', 'es-MX'. Unknown languages give English. */
export function tierStrings(language: string | null | undefined): TierStrings {
	const primary = String(language ?? '')
		.toLowerCase()
		.split(/[-_]/)[0];
	return primary === 'es' ? es : en;
}
