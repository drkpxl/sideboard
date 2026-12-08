import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ha, haBase, haConfigured, resetHa } from '#lib/server/ha.ts';
import {
	pollBins,
	pollCalendar,
	pollForecast,
	pollHistory,
	pollNws,
	pollStates,
	startPolling,
	stopPolling
} from '#lib/server/pollers.ts';
import { S, applyHaConfig, getStates } from '#lib/server/state.ts';
import { haState, setup, teardown } from '#lib/server/test-helpers.ts';
import { isReady } from '#lib/server/viewmodel.ts';

// No test here touches the network: `fetch` is replaced by a recording fake.

interface Call {
	url: string;
	method: string;
	body: unknown;
	auth: string | null;
}

type Router = (url: string, call: Call) => unknown;

function fakeFetch(router: Router) {
	const calls: Call[] = [];
	const impl = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
		const url = String(input);
		const call: Call = {
			url,
			method: init?.method ?? 'GET',
			body: init?.body ? JSON.parse(String(init.body)) : undefined,
			auth: (init?.headers as Record<string, string> | undefined)?.Authorization ?? null
		};
		calls.push(call);
		const out = router(url, call);
		if (out instanceof Response) return out;
		return new Response(JSON.stringify(out ?? []), { status: 200 });
	});
	vi.stubGlobal('fetch', impl);
	return calls;
}

const ENV_KEYS = ['SUPERVISOR_TOKEN', 'HASSIO_TOKEN', 'APP_TOKEN', 'HA_LL_ACCESS_TOKEN', 'HA_URL'];
let savedEnv: Record<string, string | undefined> = {};

function env(vars: Record<string, string>) {
	for (const k of ENV_KEYS) delete process.env[k];
	Object.assign(process.env, vars);
	resetHa();
}

function putGasUnit(unit: string) {
	S.entities['sensor.test_gas_total'] = haState('sensor.test_gas_total', '1', {
		unit_of_measurement: unit
	});
}

beforeEach(() => {
	savedEnv = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
	setup({ now: '2026-03-11T19:00:00Z' });
	env({ HA_LL_ACCESS_TOKEN: 'test-token', HA_URL: 'http://ha.test:8123' });
});
afterEach(() => {
	stopPolling();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
	for (const k of ENV_KEYS) {
		if (savedEnv[k] === undefined) delete process.env[k];
		else process.env[k] = savedEnv[k];
	}
	resetHa();
	teardown();
});

describe('HA client auth', () => {
	it('uses HA_URL plus /api with the long-lived token', async () => {
		const calls = fakeFetch(() => ({}));
		await ha('/api/config');
		expect(calls[0].url).toBe('http://ha.test:8123/api/config');
		expect(calls[0].auth).toBe('Bearer test-token');
	});

	it('falls back to config.haUrl when HA_URL is unset or empty', () => {
		env({ HA_LL_ACCESS_TOKEN: 'test-token', HA_URL: '' });
		expect(haBase()).toBe('http://127.0.0.1:8123/api'); // the fixture config's haUrl
	});

	it('a Supervisor token means the Supervisor proxy, whatever else is set', async () => {
		env({
			SUPERVISOR_TOKEN: 'sup',
			HA_LL_ACCESS_TOKEN: 'test-token',
			HA_URL: 'http://ha.test:8123'
		});
		const calls = fakeFetch(() => ({}));
		await ha('/api/states');
		expect(calls[0].url).toBe('http://supervisor/core/api/states');
		expect(calls[0].auth).toBe('Bearer sup');
	});

	it('accepts HASSIO_TOKEN and APP_TOKEN, and treats empty values as unset', () => {
		env({ SUPERVISOR_TOKEN: '', HASSIO_TOKEN: 'a' });
		expect(haBase()).toBe('http://supervisor/core/api');
		env({ SUPERVISOR_TOKEN: '', HASSIO_TOKEN: '', APP_TOKEN: 'b' });
		expect(haBase()).toBe('http://supervisor/core/api');
		env({
			SUPERVISOR_TOKEN: '',
			HASSIO_TOKEN: '',
			APP_TOKEN: '',
			HA_LL_ACCESS_TOKEN: 't',
			HA_URL: 'http://x'
		});
		expect(haBase()).toBe('http://x/api');
	});

	it('with no token it logs one line, does not exit, and requests reject', async () => {
		env({});
		const err = vi.spyOn(console, 'error').mockImplementation(() => {});
		const calls = fakeFetch(() => ({}));
		expect(haConfigured()).toBe(false);
		await expect(ha('/api/states')).rejects.toThrow('HA not configured');
		await expect(ha('/api/states')).rejects.toThrow('HA not configured');
		expect(calls).toHaveLength(0);
		expect(err).toHaveBeenCalledTimes(1);
		expect(String(err.mock.calls[0][0])).toMatch(/No auth available/);
	});

	it('rejects on a non-2xx answer with the 1.x message', async () => {
		fakeFetch(() => new Response('no', { status: 404 }));
		await expect(ha('/api/calendars/calendar.x')).rejects.toThrow(
			'HA /api/calendars/calendar.x -> 404'
		);
	});
});

describe('pollers: same requests as 1.x', () => {
	it('pollStates GETs /api/states and keeps tracked entities', async () => {
		const calls = fakeFetch(() => [
			haState('sensor.test_co_upstairs', '1'),
			haState('sensor.test_other', '2')
		]);
		await pollStates();
		expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
			'GET http://ha.test:8123/api/states'
		]);
		expect(Object.keys(getStates())).toEqual(['sensor.test_co_upstairs']);
		expect(S.haOk).toBe(true);
	});

	it('pollCalendar asks for today and tomorrow in local days and sorts all day first', async () => {
		const calls = fakeFetch((url) =>
			url.includes('start=2026-03-11')
				? [
						{ summary: ' Test Later ', start: { dateTime: '2026-03-11T23:00:00-06:00' } },
						{ summary: 'Test Holiday', start: { date: '2026-03-11' } },
						{ summary: 'Test Earlier', start: { dateTime: '2026-03-11T21:00:00Z' } },
						{ summary: '  ', start: { dateTime: '2026-03-11T20:00:00Z' } }
					]
				: [{ summary: 'Test Tomorrow', start: { dateTime: '2026-03-12T14:30:00Z' } }]
		);
		await pollCalendar();
		expect(calls.map((c) => c.url).sort()).toEqual([
			'http://ha.test:8123/api/calendars/calendar.test_family?start=2026-03-11T06:00:00.000Z&end=2026-03-12T06:00:00.000Z',
			'http://ha.test:8123/api/calendars/calendar.test_family?start=2026-03-12T06:00:00.000Z&end=2026-03-13T06:00:00.000Z'
		]);
		expect(S.calToday.map((e) => [e.summary, e.allDay])).toEqual([
			['Test Holiday', true],
			['Test Earlier', false],
			['Test Later', false]
		]);
		expect(S.calToday[0].start.toISOString()).toBe('2026-03-11T06:00:00.000Z');
		expect(S.calTomorrow.map((e) => e.summary)).toEqual(['Test Tomorrow']);
	});

	it('pollCalendar merges every extra calendar, tags each, and fetches the family one once', async () => {
		setup({
			now: '2026-03-11T19:00:00Z',
			config: {
				entities: {
					calendars: ['calendar.test_lunch', 'calendar.test_second', 'calendar.test_family']
				}
			}
		});
		const calls = fakeFetch((url) =>
			url.includes('calendar.test_lunch')
				? [{ summary: 'Test lunch: pizza', start: { dateTime: '2026-03-11T18:30:00Z' } }]
				: url.includes('calendar.test_second')
					? [{ summary: 'Test second', start: { dateTime: '2026-03-11T19:30:00Z' } }]
					: [{ summary: 'Test family', start: { dateTime: '2026-03-11T20:00:00Z' } }]
		);
		await pollCalendar();
		expect(calls).toHaveLength(6);
		expect(calls.filter((c) => c.url.includes('calendar.test_family'))).toHaveLength(2);
		expect(S.calToday.map((e) => [e.summary, e.calendar])).toEqual([
			['Test lunch: pizza', 'calendar.test_lunch'],
			['Test second', 'calendar.test_second'],
			['Test family', undefined]
		]);
	});

	it('pollCalendar keeps the other calendars when one extra calendar fails', async () => {
		setup({
			now: '2026-03-11T19:00:00Z',
			config: { entities: { calendars: ['calendar.test_lunch', 'calendar.test_second'] } }
		});
		fakeFetch((url) => {
			if (url.includes('calendar.test_lunch')) throw new Error('boom');
			return url.includes('calendar.test_second')
				? [{ summary: 'Test second', start: { dateTime: '2026-03-11T19:30:00Z' } }]
				: [{ summary: 'Test family', start: { dateTime: '2026-03-11T20:00:00Z' } }];
		});
		await pollCalendar();
		expect(S.calToday.map((e) => e.summary)).toEqual(['Test second', 'Test family']);
	});

	it('pollCalendar does nothing without a calendar', async () => {
		setup({ now: '2026-03-11T19:00:00Z', config: { entities: { familyCalendar: null } } });
		const calls = fakeFetch(() => []);
		await pollCalendar();
		expect(calls).toHaveLength(0);
	});

	it('pollBins classifies calendar events and keeps the kind and start', async () => {
		const calls = fakeFetch(() => [
			{ summary: 'Trash and Recycling pickup', start: { date: '2026-03-12' } },
			{ summary: 'Compost', start: { date: '2026-03-12' } },
			{ summary: 'Bins', start: { date: '2026-03-12' } },
			{ summary: 'Book club', start: { date: '2026-03-12' } }
		]);
		await pollBins();
		expect(calls[0].url).toBe(
			'http://ha.test:8123/api/calendars/calendar.test_bins?start=2026-03-11T06:00:00.000Z&end=2026-03-13T06:00:00.000Z'
		);
		expect(S.binsEvents.map((b) => b.kind)).toEqual(['trash & recycling', 'compost', 'bins']);
		expect(S.binsEvents[0].when).toBe('2026-03-12T06:00:00.000Z');
	});

	it('pollBins reads a todo list through the service call', async () => {
		setup({ now: '2026-03-11T19:00:00Z', config: { entities: { binsSource: 'todo.test_bins' } } });
		env({ HA_LL_ACCESS_TOKEN: 'test-token', HA_URL: 'http://ha.test:8123' }); // setup() pins the dummy URL
		const calls = fakeFetch(() => ({
			service_response: {
				'todo.test_bins': {
					items: [
						{ summary: 'Take out trash', due: '2026-03-12' },
						{ summary: 'Trash', due: '2026-03-20' }, // beyond the horizon
						{ summary: 'Trash, no date' }
					]
				}
			}
		}));
		await pollBins();
		expect(calls[0]).toMatchObject({
			method: 'POST',
			url: 'http://ha.test:8123/api/services/todo/get_items?return_response',
			body: { entity_id: 'todo.test_bins', status: 'needs_action' }
		});
		expect(S.binsEvents).toEqual([{ when: '2026-03-12T06:00:00.000Z', kind: 'trash' }]);
	});

	it('pollBins hides the footer on 404, 400 and 500 but rethrows other failures', async () => {
		fakeFetch(() => new Response('x', { status: 404 }));
		await expect(pollBins()).resolves.toBeUndefined();
		expect(S.binsEvents).toEqual([]);
		fakeFetch(() => new Response('x', { status: 401 }));
		await expect(pollBins()).rejects.toThrow('-> 401');
	});

	it('pollForecast posts daily and hourly requests for the weather entity', async () => {
		const calls = fakeFetch((_u, c) => ({
			service_response: {
				'weather.test_home': {
					forecast: [
						{ datetime: '2026-03-11T18:00:00Z', condition: (c.body as { type: string }).type }
					]
				}
			}
		}));
		await pollForecast();
		expect(calls.map((c) => c.body)).toEqual(
			expect.arrayContaining([
				{ entity_id: 'weather.test_home', type: 'daily' },
				{ entity_id: 'weather.test_home', type: 'hourly' }
			])
		);
		expect(
			calls.every(
				(c) =>
					c.url === 'http://ha.test:8123/api/services/weather/get_forecasts?return_response'
			)
		).toBe(true);
		expect(S.daily[0].condition).toBe('daily');
		expect(S.hourly[0].condition).toBe('hourly');
	});

	it('pollHistory requests each meter from local midnight and derives hours, live kW and gas', async () => {
		putGasUnit('ft³');
		const calls = fakeFetch((url) => {
			if (url.includes('test_energy_today'))
				return [
					[
						{ state: '0', last_changed: '2026-03-11T06:05:00Z' },
						{ state: '1', last_changed: '2026-03-11T06:50:00Z' },
						{ state: '2.5', last_changed: '2026-03-11T18:50:00Z' },
						{ state: '3.0', last_changed: '2026-03-11T18:55:00Z' }
					]
				];
			if (url.includes('test_water_today'))
				return [[{ state: '5', last_changed: '2026-03-11T06:05:00Z' }]];
			return [
				[
					{ state: '100', last_changed: '2026-03-11T06:00:00Z' },
					{ state: '200', last_changed: '2026-03-11T18:00:00Z' }
				]
			];
		});
		await pollHistory();
		const urls = calls.map((c) => c.url).sort();
		expect(urls).toEqual([
			'http://ha.test:8123/api/history/period/2026-03-11T06:00:00.000Z?filter_entity_id=sensor.test_energy_today&minimal_response&no_attributes',
			'http://ha.test:8123/api/history/period/2026-03-11T06:00:00.000Z?filter_entity_id=sensor.test_gas_total&minimal_response&no_attributes',
			'http://ha.test:8123/api/history/period/2026-03-11T06:00:00.000Z?filter_entity_id=sensor.test_water_today&minimal_response&no_attributes'
		]);
		expect(S.powerHours[0]).toBe(1);
		expect(S.powerHours[12]).toBe(1.5 + 0.5);
		expect(S.waterHours[0]).toBe(0);
		// 2.5 -> 3.0 over 5 minutes = 6 kW (the 18:50 and 18:55 points are inside the last 12 minutes).
		expect(S.powerNowKw).toBeCloseTo(6, 5);
		expect(S.gasToday?.unit).toBe('therm');
		expect(S.gasToday?.value).toBeCloseTo(100 * 0.01037, 8);
	});

	it('pollHistory leaves other gas units as they are, and null with no readings', async () => {
		putGasUnit('m³');
		fakeFetch((url) =>
			url.includes('test_gas_total')
				? [
						[
							{ state: '1', last_changed: '2026-03-11T06:00:00Z' },
							{ state: '1.5', last_changed: '2026-03-11T12:00:00Z' }
						]
					]
				: [[]]
		);
		await pollHistory();
		expect(S.gasToday).toEqual({ value: 0.5, unit: 'm³' });
		expect(S.powerNowKw).toBeNull();
		fakeFetch(() => [[]]);
		await pollHistory();
		expect(S.gasToday).toBeNull();
	});

	it('pollNws makes no call when disabled, with an NWS entity, or without a point', async () => {
		const calls = fakeFetch(() => ({ features: [] }));
		applyHaConfig({ latitude: 40, longitude: -105 });
		await pollNws(); // fixture: nws.enabled is false
		setup({
			now: '2026-03-11T19:00:00Z',
			config: { nws: { enabled: true, userAgent: 'x' } }
		});
		await pollNws(); // no point yet (setup reset the meta)
		setup({
			now: '2026-03-11T19:00:00Z',
			config: {
				nws: { enabled: true, userAgent: 'x' },
				entities: { nwsAlertEntity: 'sensor.test_nws' }
			}
		});
		applyHaConfig({ latitude: 40, longitude: -105 });
		await pollNws();
		expect(calls).toHaveLength(0);
	});

	it('pollNws asks api.weather.gov for the point and keeps actual warnings', async () => {
		setup({
			now: '2026-03-11T19:00:00Z',
			config: { nws: { enabled: true, userAgent: 'sideboard-test' } }
		});
		applyHaConfig({ latitude: 40.0150001, longitude: -105.27 });
		const calls = fakeFetch(() => ({
			features: [
				{
					properties: {
						status: 'Actual',
						event: 'Red Flag Warning',
						severity: 'Severe',
						ends: '2026-03-12T01:00:00Z'
					}
				},
				{ properties: { status: 'Actual', event: 'Frost Advisory', severity: 'Minor' } },
				{ properties: { status: 'Test', event: 'Tornado Warning', severity: 'Extreme' } }
			]
		}));
		await pollNws();
		expect(calls[0].url).toBe('https://api.weather.gov/alerts/active?point=40.0150,-105.2700');
		expect(S.nwsAlerts).toEqual([
			{
				event: 'Red Flag Warning',
				headline: undefined,
				ends: '2026-03-12T01:00:00Z',
				severity: 'Severe'
			}
		]);
	});
});

describe('startPolling and readiness', () => {
	const router: Router = (url) => {
		if (url.endsWith('/api/states')) return [haState('sensor.test_co_upstairs', '1')];
		if (url.includes('/calendars/')) return [];
		if (url.includes('get_forecasts')) return { service_response: {} };
		if (url.includes('/history/')) return [[]];
		return {};
	};

	it('is not ready before the first round, and ready once every poller has settled', async () => {
		const calls = fakeFetch(router);
		expect(isReady()).toBe(false);
		const done = startPolling();
		expect(isReady()).toBe(false);
		await done;
		expect(isReady()).toBe(true);
		expect(S.haOk).toBe(true);
		// states, 2 calendar, 1 bins calendar, 2 forecast, 3 history; nws is disabled: 9 requests.
		expect(calls).toHaveLength(9);
	});

	it('runs the first round of every poller concurrently', async () => {
		let inflight = 0;
		let peak = 0;
		vi.stubGlobal(
			'fetch',
			vi.fn(async (input: string) => {
				inflight++;
				peak = Math.max(peak, inflight);
				await new Promise((r) => setTimeout(r, 10));
				inflight--;
				const out = router(String(input), {} as Call);
				return new Response(JSON.stringify(out), { status: 200 });
			})
		);
		await startPolling();
		expect(peak).toBeGreaterThan(5);
	});

	it('is ready after a failed round too, with haOk false, and logs the failures', async () => {
		const err = vi.spyOn(console, 'error').mockImplementation(() => {});
		fakeFetch(() => new Response('down', { status: 502 }));
		await startPolling();
		expect(isReady()).toBe(true);
		expect(S.haOk).toBe(false);
		expect(S.lastError).toMatch(/-> /);
		const lines = err.mock.calls.map((c) => c.join(' '));
		expect(lines.some((l) => /states HA \/api\/states -> 502/.test(l))).toBe(true);
	});

	it('a states run that outlasts the interval is not joined by a second one', async () => {
		vi.useFakeTimers();
		try {
			let statesCalls = 0;
			vi.stubGlobal(
				'fetch',
				vi.fn(async (input: string) => {
					const url = String(input);
					if (url.endsWith('/api/states')) {
						statesCalls++;
						// Home Assistant hangs for 50 seconds: more than two intervals of 20 seconds.
						await new Promise((r) => setTimeout(r, 50_000));
					}
					return new Response(JSON.stringify(router(url, {} as Call)), { status: 200 });
				})
			);
			void startPolling();
			await vi.advanceTimersByTimeAsync(0);
			expect(statesCalls).toBe(1);
			await vi.advanceTimersByTimeAsync(45_000); // ticks at 20 s and 40 s, run 1 still going
			expect(statesCalls).toBe(1);
			await vi.advanceTimersByTimeAsync(10_000); // 55 s: run 1 finished at 50 s
			expect(statesCalls).toBe(1);
			await vi.advanceTimersByTimeAsync(10_000); // 65 s: the tick at 60 s starts a new run
			expect(statesCalls).toBe(2);
		} finally {
			stopPolling();
			vi.useRealTimers();
		}
	});

	it('does not start twice', async () => {
		const calls = fakeFetch(router);
		await startPolling();
		const n = calls.length;
		await startPolling();
		expect(calls).toHaveLength(n);
	});
});
