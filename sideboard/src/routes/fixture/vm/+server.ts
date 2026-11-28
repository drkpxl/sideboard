// Scratch harness for R5: the fixture viewmodel as JSON, for the stream test.
import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { buildFixture } from '../fixture-data';

export const GET: RequestHandler = ({ url }) => json(buildFixture(url.searchParams.get('variant')));
