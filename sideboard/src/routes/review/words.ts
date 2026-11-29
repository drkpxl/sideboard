/**
 * Every label and fixed word of /review, by language. The language follows the viewmodel locale, as
 * /probe and /size do, and `?lang=es` or `?lang=en` overrides it. Both tables hold the same keys: the
 * type enforces it. No em dashes, no en dashes.
 */

export interface Words {
	title: string;
	intro: string;
	readOnly: string;
	household: string;
	stateHeading: string;
	mode: string;
	model: string;
	endpoint: string;
	interval: string;
	lastRun: string;
	key: string;
	configFolder: string;
	dataFolder: string;
	timer: string;
	yes: string;
	no: string;
	notSet: string;
	never: string;
	minutes: string;
	timerOn: string;
	timerOff: string;
	problemNoModel: string;
	problemBadKey: string;
	runsHeading: string;
	noRuns: string;
	skipped: string;
	notSkipped: string;
	ms: string;
	picked: string;
	pickedNothing: string;
	forMinutes: string;
	nearHeading: string;
	whyLabel: string;
	errorLabel: string;
	invalid: string;
	candidates: string;
	noCandidates: string;
	kind: Record<string, string>;
	modes: Record<string, string>;
	reasons: Record<string, string>;
}

const EN: Words = {
	title: 'Review: what the editor did',
	intro: 'The editor looks at a short list of things it already knows and decides whether any is worth one line on the wall.',
	readOnly: 'This page only reads: it changes nothing.',
	household: 'It lists household text, such as calendar events and headlines. Anyone who can reach this add-on on your home network can read it.',
	stateHeading: 'State',
	mode: 'Mode',
	model: 'Model',
	endpoint: 'Endpoint host',
	interval: 'Runs every',
	lastRun: 'Last run',
	key: 'Key is set',
	configFolder: 'Folder for interests and policy',
	dataFolder: 'Folder for the log',
	timer: 'Timer',
	yes: 'yes',
	no: 'no',
	notSet: 'not set',
	never: 'none yet',
	minutes: 'min',
	timerOn: 'running',
	timerOff: 'not running',
	problemNoModel: 'The mode is on but no model name is set, so the editor stays off.',
	problemBadKey: 'The key holds a character that cannot be sent, so the editor stays off.',
	runsHeading: 'Last runs, newest first',
	noRuns: 'No runs yet. The first run comes a minute after the first answer from Home Assistant.',
	skipped: 'Skipped',
	notSkipped: 'Asked the model',
	ms: 'ms',
	picked: 'Line',
	pickedNothing: 'Picked nothing',
	forMinutes: 'for',
	nearHeading: 'Near misses',
	whyLabel: 'Why',
	errorLabel: 'Error',
	invalid: 'Invalid answer',
	candidates: 'Candidates sent',
	noCandidates: 'none',
	kind: { weather: 'weather', calendar: 'calendar', headline: 'headline', house: 'house' },
	modes: { off: 'off', shadow: 'shadow (logs only)', live: 'live' },
	reasons: {
		unchanged: 'nothing changed since the last run',
		ha_offline: 'Home Assistant is not answering',
		emergency: 'an emergency is showing',
		no_candidates: 'no candidates'
	}
};

const ES: Words = {
	title: 'Revisión: lo que hizo el editor',
	intro: 'El editor mira una lista corta de cosas que ya sabe y decide si alguna merece una línea en la pared.',
	readOnly: 'Esta página solo lee: no cambia nada.',
	household: 'Muestra textos de la casa, como eventos del calendario y titulares. Cualquiera que llegue a este complemento desde tu red doméstica puede leerlos.',
	stateHeading: 'Estado',
	mode: 'Modo',
	model: 'Modelo',
	endpoint: 'Servidor del modelo',
	interval: 'Se ejecuta cada',
	lastRun: 'Última ronda',
	key: 'Hay una clave',
	configFolder: 'Carpeta de intereses y política',
	dataFolder: 'Carpeta del registro',
	timer: 'Temporizador',
	yes: 'sí',
	no: 'no',
	notSet: 'sin definir',
	never: 'ninguna todavía',
	minutes: 'min',
	timerOn: 'en marcha',
	timerOff: 'detenido',
	problemNoModel: 'El modo está activado pero no hay nombre de modelo, así que el editor sigue apagado.',
	problemBadKey: 'La clave tiene un carácter que no se puede enviar, así que el editor sigue apagado.',
	runsHeading: 'Últimas rondas, la más reciente primero',
	noRuns: 'Aún no hay rondas. La primera llega un minuto después de la primera respuesta de Home Assistant.',
	skipped: 'Omitida',
	notSkipped: 'Se preguntó al modelo',
	ms: 'ms',
	picked: 'Línea',
	pickedNothing: 'No eligió nada',
	forMinutes: 'durante',
	nearHeading: 'Casi elegidas',
	whyLabel: 'Motivo',
	errorLabel: 'Error',
	invalid: 'Respuesta no válida',
	candidates: 'Candidatas enviadas',
	noCandidates: 'ninguna',
	kind: { weather: 'clima', calendar: 'calendario', headline: 'titular', house: 'casa' },
	modes: { off: 'apagado', shadow: 'sombra (solo registra)', live: 'en vivo' },
	reasons: {
		unchanged: 'nada cambió desde la última ronda',
		ha_offline: 'Home Assistant no responde',
		emergency: 'hay una emergencia en pantalla',
		no_candidates: 'sin candidatas'
	}
};

export const WORDS: { en: Words; es: Words } = { en: EN, es: ES };

/** The language to use: `?lang=` when it names one we have, else the viewmodel locale. */
export function pickLang(override: string | null, locale: string): 'en' | 'es' {
	const o = (override ?? '').toLowerCase().slice(0, 2);
	if (o === 'en' || o === 'es') return o;
	return locale.toLowerCase().startsWith('es') ? 'es' : 'en';
}
