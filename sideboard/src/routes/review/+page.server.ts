import type { PageServerLoad } from './$types';
import { buildReview } from '#lib/server/editor/review.ts';
import { editorStatus, reviewRuns } from '#lib/server/editor/status.ts';
import { WORDS, pickLang } from './words.ts';

/**
 * /review: a read-only tool page. The editor's state and its last 40 runs, painted on the server. It
 * reads what the editor already holds and its log file, calls nothing and writes nothing. The
 * language follows the viewmodel locale; `?lang=es` or `?lang=en` overrides it. It lists household
 * text, as the board does. The model key is only ever reported as set or not set.
 */
export const load: PageServerLoad = async ({ url, parent }) => {
	const { vm } = await parent();
	const lang = pickLang(url.searchParams.get('lang'), vm.locale);
	const words = WORDS[lang];
	return {
		lang,
		words,
		model: buildReview(editorStatus(), reviewRuns(40), words, vm.tz)
	};
};
