import type { PageServerLoad } from './$types';
import { demoOverlay } from '#lib/server/demo.ts';

/**
 * `?emergency=demo`, `?actnow=demo` and `?alert=demo` build a demo overlay on
 * the server so the first paint carries it. Without a demo parameter `demo` is
 * null and the page carries nothing extra. The overlay never touches the live
 * viewmodel, the stream or `/api/viewmodel`.
 */
export const load: PageServerLoad = ({ url }) => ({ demo: demoOverlay(url.searchParams) });
