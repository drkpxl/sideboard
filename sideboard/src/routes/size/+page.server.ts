import type { PageServerLoad } from './$types';

/** The page's few words, by language. The language follows the viewmodel locale. */
const WORDS = {
	en: {
		hint: 'Tap right: larger. Tap left: smaller.',
		larger: 'Larger',
		smaller: 'Smaller'
	},
	es: {
		hint: 'Toca a la derecha: más grande. Toca a la izquierda: más pequeño.',
		larger: 'Más grande',
		smaller: 'Más pequeño'
	}
} as const;

/** `?scale=` clamped to 0.6 to 1.4 and kept to one decimal. Null when absent or not a number. */
function parseScale(raw: string | null): number | null {
	if (raw === null || raw.trim() === '') return null;
	const n = Number(raw);
	if (!Number.isFinite(n)) return null;
	const tenths = Math.trunc(Math.min(1.4, Math.max(0.6, n)) * 10 + 0.5);
	return tenths / 10;
}

export const load: PageServerLoad = async ({ url, parent }) => {
	const { vm } = await parent();
	const words = vm.locale.toLowerCase().startsWith('es') ? WORDS.es : WORDS.en;
	return { scale: parseScale(url.searchParams.get('scale')), words };
};
