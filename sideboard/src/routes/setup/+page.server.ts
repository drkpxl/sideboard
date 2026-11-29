import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { getConfig } from '#lib/server/config.ts';
import { buildSetupModel, configToOptions, optionsFromPairs } from '#lib/server/setup.ts';
import { getCatalog, getHaLink, getStates } from '#lib/server/state.ts';
import { WORDS, pickLang } from './words.ts';

/**
 * /setup: a read-only tool page. It reads the config the app has loaded and the states it
 * already holds from the last poll (no call to Home Assistant, no timer of its own), and it
 * writes nothing. `?f=1` plus the form fields (what the page's own form sends without
 * JavaScript) shows those choices instead of the current config. 404 when `setup_page` is false.
 */
export const load: PageServerLoad = async ({ url, parent }) => {
	const config = getConfig();
	if (config.setupPage === false) error(404, 'Not found');

	const { vm } = await parent();
	const lang = pickLang(url.searchParams.get('lang'), vm.locale);
	const link = getHaLink();
	const chosen = url.searchParams.has('f')
		? optionsFromPairs(url.searchParams.entries(), configToOptions(config))
		: null;

	return {
		model: buildSetupModel({
			config,
			catalog: getCatalog(),
			states: getStates(),
			known: link.since !== null,
			offline: link.offline,
			words: WORDS[lang],
			lang,
			chosen
		}),
		// Kept in the form, so a reload without JavaScript stays in the language the page was in.
		langOverride: url.searchParams.has('lang') ? lang : null
	};
};
