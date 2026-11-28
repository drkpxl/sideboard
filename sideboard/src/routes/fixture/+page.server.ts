// Scratch harness for R5. The orchestrator deletes this route after the wave.
import type { PageServerLoad } from './$types';
import { buildFixture } from './fixture-data';

export const load: PageServerLoad = ({ url }) => {
	return {
		vm: buildFixture(url.searchParams.get('variant')),
		// Read by the root layout: the fixture must not open the event stream.
		noStream: !url.searchParams.has('stream')
	};
};
