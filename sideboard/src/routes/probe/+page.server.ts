import type { PageServerLoad } from './$types';

/**
 * Every label and fixed word of /probe, by language. The language follows the viewmodel
 * locale, as /size does. Both tables must hold the same keys: the type below enforces it.
 */
interface Words {
	title: string;
	version: string;
	android: string;
	ua: string;
	viewport: string;
	visualViewport: string;
	screen: string;
	dpr: string;
	secure: string;
	audio: string;
	audioAfterTap: string;
	wakeLock: string;
	storage: string;
	stream: string;
	lastFrame: string;
	domNodes: string;
	heap: string;
	server: string;
	generatedAt: string;
	haOk: string;
	tz: string;
	locale: string;
	screenChosen: string;
	uiScale: string;
	yes: string;
	no: string;
	needsTap: string;
	notYet: string;
	notConnected: string;
	notReported: string;
	checking: string;
	unknown: string;
	min: string;
	sec: string;
	mb: string;
}

const WORDS: { en: Words; es: Words } = {
	en: {
		title: 'Probe: kiosk browser check',
		version: 'Browser version',
		android: 'Android',
		ua: 'User agent',
		viewport: 'Viewport',
		visualViewport: 'Visual viewport',
		screen: 'Screen',
		dpr: 'Pixel ratio',
		secure: 'Secure context',
		audio: 'Audio without a tap',
		audioAfterTap: 'After a tap',
		wakeLock: 'Wake Lock API',
		storage: 'Storage',
		stream: 'Stream open for',
		lastFrame: 'Last frame at',
		domNodes: 'DOM nodes',
		heap: 'JS heap',
		server: 'Server',
		generatedAt: 'Generated at',
		haOk: 'Home Assistant ok',
		tz: 'Time zone',
		locale: 'Language',
		screenChosen: 'Screen chosen',
		uiScale: 'UI scale',
		yes: 'yes',
		no: 'no',
		needsTap: 'no, needs a tap',
		notYet: 'tap the page to test',
		notConnected: 'not connected',
		notReported: 'not reported',
		checking: 'checking',
		unknown: 'unknown',
		min: 'min',
		sec: 's',
		mb: 'MB'
	},
	es: {
		title: 'Sonda: revisión del navegador del quiosco',
		version: 'Versión del navegador',
		android: 'Android',
		ua: 'Agente de usuario',
		viewport: 'Ventana',
		visualViewport: 'Ventana visual',
		screen: 'Pantalla',
		dpr: 'Densidad de píxeles',
		secure: 'Contexto seguro',
		audio: 'Audio sin tocar',
		audioAfterTap: 'Después de tocar',
		wakeLock: 'API Wake Lock',
		storage: 'Almacenamiento',
		stream: 'Flujo abierto desde hace',
		lastFrame: 'Último mensaje a las',
		domNodes: 'Nodos DOM',
		heap: 'Memoria JS',
		server: 'Servidor',
		generatedAt: 'Generado a las',
		haOk: 'Home Assistant bien',
		tz: 'Zona horaria',
		locale: 'Idioma',
		screenChosen: 'Pantalla elegida',
		uiScale: 'Escala de la interfaz',
		yes: 'sí',
		no: 'no',
		needsTap: 'no, necesita un toque',
		notYet: 'toca la página para probar',
		notConnected: 'sin conexión',
		notReported: 'no informado',
		checking: 'comprobando',
		unknown: 'desconocido',
		min: 'min',
		sec: 's',
		mb: 'MB'
	}
};

export const load: PageServerLoad = async ({ parent }) => {
	const { vm } = await parent();
	const words = vm.locale.toLowerCase().startsWith('es') ? WORDS.es : WORDS.en;
	return {
		words,
		// The server side of the picture, as the page load saw it. Plain strings, ready to show.
		server: {
			generatedAt: vm.generatedAt.replace(/\.\d+Z$/, 'Z'),
			haOk: vm.haOk,
			tz: vm.tz,
			locale: vm.locale,
			screen: vm.screen,
			uiScale: String(vm.layout.uiScale)
		}
	};
};
