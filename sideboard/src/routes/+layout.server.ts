import type { LayoutServerLoad } from './$types';
import { getViewmodel } from '#lib/server/viewmodel.ts';

/**
 * Every page gets the current viewmodel, so the first paint is server-rendered
 * (never an empty body). `getViewmodel` never throws: before any poll it is a
 * complete viewmodel with `haOk` false.
 */
export const load: LayoutServerLoad = () => ({ vm: getViewmodel() });
