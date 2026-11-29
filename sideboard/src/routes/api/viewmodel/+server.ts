import type { RequestHandler } from './$types';
import { getViewmodelJson, isReady, refreshViewmodel } from '#lib/server/viewmodel.ts';

/**
 * 503 with `{}` until the first round of every poller has settled, then 200
 * with the current viewmodel. Stricter than 1.x on purpose: a client that
 * takes the first 200 sees calendar and forecast data already applied.
 */
export const GET: RequestHandler = () => {
	const headers = { 'Content-Type': 'application/json', 'Cache-Control': 'no-cache' };
	if (!isReady()) return new Response('{}', { status: 503, headers });
	return new Response(refreshViewmodel() ?? getViewmodelJson(), { status: 200, headers });
};
