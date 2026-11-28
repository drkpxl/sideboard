import type { Handle, ServerInit } from '@sveltejs/kit/hooks';
import { startBackend, stopPolling } from '#lib/server/pollers.ts';
import { closeAll } from '#lib/server/sse.ts';
import { safeLangTag } from '#lib/server/page-lang.ts';
import { getViewmodel } from '#lib/server/viewmodel.ts';

const SHUTDOWN_KEY = Symbol.for('sideboard.shutdown');
const g = globalThis as unknown as Record<symbol, boolean | undefined>;

/**
 * adapter-node waits for open connections before it emits `sveltekit:shutdown`,
 * and an event stream never ends on its own. So on SIGTERM and SIGINT we end
 * every stream and stop the pollers ourselves, which lets the server close at
 * once. If anything still holds the process open, exit after 1.5 seconds (the
 * timer is unref'd, so it never keeps a finished process alive).
 */
function registerShutdown(): void {
	if (g[SHUTDOWN_KEY]) return;
	g[SHUTDOWN_KEY] = true;
	const stop = () => {
		stopPolling();
		closeAll();
		const t = setTimeout(() => process.exit(0), 1500);
		(t as unknown as { unref?: () => void }).unref?.();
	};
	process.once('SIGTERM', stop);
	process.once('SIGINT', stop);
}

/**
 * Runs once when the server starts, in `vite dev` and in the built app.
 * It does not wait for Home Assistant: the board serves straight away from a
 * complete placeholder viewmodel and fills in as the first poll round lands.
 * `startBackend` guards against a second start.
 */
export const init: ServerInit = () => {
	registerShutdown();
	void startBackend();
};

/**
 * Fills the `%sideboard.lang%` placeholder in `app.html` with the viewmodel's
 * language tag, so the first paint carries the right `lang` attribute.
 */
export const handle: Handle = ({ event, resolve }) =>
	resolve(event, {
		transformPageChunk: ({ html }) =>
			html.replace('%sideboard.lang%', safeLangTag(getViewmodel().locale))
	});
