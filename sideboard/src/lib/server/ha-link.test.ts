import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetHa } from '#lib/server/ha.ts';
import { pollStates } from '#lib/server/pollers.ts';
import { S, getHaLink } from '#lib/server/state.ts';
import { haState, setup, teardown } from '#lib/server/test-helpers.ts';
import { buildTiers, buildViewmodel } from '#lib/server/viewmodel.ts';

// No network: `fetch` is replaced. 19:42Z is 1:42 PM in Denver.
const NOW = '2026-03-11T19:42:00Z';
const LEAK = 'binary_sensor.test_leak_garage';

let answer: 'ok' | 'fail' = 'ok';

beforeEach(() => {
	answer = 'ok';
	setup({ now: NOW });
	vi.stubGlobal(
		'fetch',
		vi.fn(async () => {
			if (answer === 'fail') throw new TypeError('fetch failed');
			return new Response(JSON.stringify([haState(LEAK, 'on')]), { status: 200 });
		})
	);
});
afterEach(() => {
	vi.unstubAllGlobals();
	teardown();
});

async function poll() {
	try {
		await pollStates();
	} catch {
		// the poll loop logs it; the failure count is what matters here
	}
}

describe('the offline rule', () => {
	it('is not offline before any poll, and has no since time', () => {
		expect(getHaLink()).toEqual({ offline: false, since: null });
	});

	it('takes three failed polls in a row: two are not yet, three are', async () => {
		answer = 'fail';
		await poll();
		await poll();
		expect(getHaLink().offline).toBe(false);
		await poll();
		expect(getHaLink()).toEqual({ offline: true, since: null });
	});

	it('counts only failures in a row: a success in between resets the run', async () => {
		answer = 'fail';
		await poll();
		await poll();
		answer = 'ok';
		await poll();
		answer = 'fail';
		await poll();
		await poll();
		expect(getHaLink().offline).toBe(false);
	});

	it('one success clears it, and since is the time of that poll', async () => {
		answer = 'fail';
		for (let i = 0; i < 4; i++) await poll();
		expect(getHaLink().offline).toBe(true);
		answer = 'ok';
		await poll();
		expect(getHaLink()).toEqual({ offline: false, since: new Date(NOW) });
	});

	it('keeps the time of the last good poll while offline', async () => {
		await poll();
		process.env.SIDEBOARD_NOW = '2026-03-11T20:30:00Z';
		answer = 'fail';
		for (let i = 0; i < 3; i++) await poll();
		expect(getHaLink()).toEqual({ offline: true, since: new Date(NOW) });
	});

	it('is offline when Home Assistant is not configured at all', () => {
		setup({ now: NOW, haConfigured: false });
		expect(getHaLink().offline).toBe(true);
		// A URL with no token is not configured either.
		process.env.HA_URL = 'http://127.0.0.1:9';
		resetHa();
		expect(getHaLink().offline).toBe(true);
		// A token and a URL are.
		process.env.HA_LL_ACCESS_TOKEN = 'test-token';
		resetHa();
		expect(getHaLink().offline).toBe(false);
	});
});

describe('tiers while offline', () => {
	it('before any answer: only the offline item, with no time, and no sensor items', async () => {
		answer = 'fail';
		for (let i = 0; i < 3; i++) await poll();
		expect(S.haOk).toBe(false);
		expect(buildTiers()).toEqual({
			emergency: [],
			actNow: [{ id: 'ha_offline', kind: 'ha_offline', text: 'Home Assistant not answering' }]
		});
		const vm = buildViewmodel();
		expect(vm.haOk).toBe(false);
		expect(vm.layout.actNow.lines).toEqual([{ id: 'ha_offline', text: 'Home Assistant not answering' }]);
	});

	it('before any answer and before the third failure: empty, as before', async () => {
		answer = 'fail';
		await poll();
		expect(buildTiers()).toEqual({ emergency: [], actNow: [] });
	});

	it('never configured: the offline item shows at once', () => {
		setup({ now: NOW, haConfigured: false });
		expect(buildTiers().actNow.map((i) => i.kind)).toEqual(['ha_offline']);
	});

	it('after a good start the last known states keep driving the other items', async () => {
		await poll();
		expect(S.haOk).toBe(true);
		expect(buildTiers().emergency.map((i) => i.kind)).toEqual(['leak']);
		expect(buildTiers().actNow.map((i) => i.kind)).not.toContain('ha_offline');

		answer = 'fail';
		for (let i = 0; i < 3; i++) await poll();
		const t = buildTiers();
		// The leak that was showing stays, and the offline item is first with the time of the last answer.
		expect(t.emergency.map((i) => i.kind)).toEqual(['leak']);
		expect(t.actNow[0]).toEqual({
			id: 'ha_offline',
			kind: 'ha_offline',
			text: 'Home Assistant not answering since 1:42 PM'
		});
		expect(t.actNow.length).toBeGreaterThan(1); // the other sensors read "not found" from the last states
		// haOk keeps its 1.x meaning: the last poll that worked.
		expect(buildViewmodel().haOk).toBe(true);

		answer = 'ok';
		await poll();
		expect(buildTiers().actNow.map((i) => i.kind)).not.toContain('ha_offline');
	});
});
