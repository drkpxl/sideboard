import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { editorArmed, editorEnabled, editorStatesOk, offCode, offReason, startEditor, stopEditor } from '#lib/server/editor/loop.ts';
import { M, resetMemory } from '#lib/server/editor/memory.ts';
import { pollStates, startPolling, stopPolling } from '#lib/server/pollers.ts';
import { haState, setup, teardown } from '#lib/server/test-helpers.ts';
import { normalizeConfig } from '#lib/server/config.ts';

const MIN = 60_000;
let logs: string[];

const on = (over: Record<string, unknown> = {}) =>
	setup({ now: '2026-03-11T19:00:00Z', config: { editorMode: 'shadow', editorModel: 'test-model', ...over } });

beforeEach(() => {
	vi.useFakeTimers();
	resetMemory();
	logs = [];
	for (const m of ['log', 'error'] as const) {
		vi.spyOn(console, m).mockImplementation((...a: unknown[]) => void logs.push(a.map(String).join(' ')));
	}
});
afterEach(() => {
	stopEditor();
	stopPolling();
	vi.useRealTimers();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
	delete process.env.SIDEBOARD_EDITOR_FIRST_MS;
	delete process.env.SIDEBOARD_EDITOR_INTERVAL_MS;
	teardown();
});

describe('when the timer never starts', () => {
	it('mode off: no timer, no log line, however long we wait', () => {
		setup({ now: '2026-03-11T19:00:00Z', config: { editorMode: 'off', editorModel: 'test-model' } });
		const run = vi.fn(async () => {});
		expect(startEditor(run)).toBe(false);
		editorStatesOk();
		vi.advanceTimersByTime(300 * MIN);
		expect(run).not.toHaveBeenCalled();
		expect(editorArmed()).toBe(false);
		expect(vi.getTimerCount()).toBe(0);
		expect(logs).toEqual([]);
	});

	it('no mode at all is off', () => {
		setup({ now: '2026-03-11T19:00:00Z' });
		expect(startEditor(vi.fn(async () => {}))).toBe(false);
		expect(logs).toEqual([]);
	});

	it('no model name: no timer, and one log line that says why', () => {
		on({ editorModel: '' });
		const run = vi.fn(async () => {});
		expect(startEditor(run)).toBe(false);
		editorStatesOk();
		vi.advanceTimersByTime(300 * MIN);
		expect(run).not.toHaveBeenCalled();
		expect(vi.getTimerCount()).toBe(0);
		expect(logs).toHaveLength(1);
		expect(logs[0]).toMatch(/editor_model is empty/);
		expect(M.offReason).toMatch(/editor_model/);
	});

	it('a key with a control character is rejected like the token: no timer, one line, never the value', () => {
		const bad = 'abc\ndef-secret-part';
		on({ editorApiKey: bad });
		const run = vi.fn(async () => {});
		expect(startEditor(run)).toBe(false);
		editorStatesOk();
		vi.advanceTimersByTime(300 * MIN);
		expect(run).not.toHaveBeenCalled();
		expect(logs).toHaveLength(1);
		expect(logs[0]).toMatch(/control or non-ASCII/);
		expect(logs.join('')).not.toContain('def-secret-part');
		expect(offCode(normalizeConfig({ editorMode: 'live', editorModel: 'm', editorApiKey: '\u00e9key' }))).toBe('bad_key');
	});

	it('says which config can run', () => {
		expect(editorEnabled(normalizeConfig({}))).toBe(false);
		expect(editorEnabled(normalizeConfig({ editorMode: 'shadow' }))).toBe(false);
		expect(editorEnabled(normalizeConfig({ editorMode: 'shadow', editorModel: 'm' }))).toBe(true);
		expect(editorEnabled(normalizeConfig({ editorMode: 'live', editorModel: 'm', editorApiKey: 'good-key' }))).toBe(true);
		expect(offReason(normalizeConfig({ editorMode: 'off' }))).toBeNull();
		expect(offCode(normalizeConfig({ editorMode: 'live', editorModel: '' }))).toBe('no_model');
	});
});

describe('the timer', () => {
	it('arms, but waits for the first good states poll', () => {
		on();
		const run = vi.fn(async () => {});
		expect(startEditor(run)).toBe(true);
		expect(editorArmed()).toBe(true);
		expect(M.active).toBe(true);
		vi.advanceTimersByTime(30 * MIN);
		expect(run).not.toHaveBeenCalled();
	});

	it('first run 60 seconds after the first good poll, then every editor_minutes', async () => {
		on({ editorMinutes: 15 });
		const run = vi.fn(async () => {});
		startEditor(run);
		editorStatesOk();
		await vi.advanceTimersByTimeAsync(59_999);
		expect(run).toHaveBeenCalledTimes(0);
		await vi.advanceTimersByTimeAsync(1);
		expect(run).toHaveBeenCalledTimes(1);
		await vi.advanceTimersByTimeAsync(15 * MIN - 1);
		expect(run).toHaveBeenCalledTimes(1);
		await vi.advanceTimersByTimeAsync(1);
		expect(run).toHaveBeenCalledTimes(2);
		await vi.advanceTimersByTimeAsync(15 * MIN);
		expect(run).toHaveBeenCalledTimes(3);
	});

	it('uses the number of minutes of the option, clamped to 5 to 120 by the config', async () => {
		on({ editorMinutes: 1 });
		const run = vi.fn(async () => {});
		startEditor(run);
		editorStatesOk();
		await vi.advanceTimersByTimeAsync(MIN);
		expect(run).toHaveBeenCalledTimes(1);
		await vi.advanceTimersByTimeAsync(5 * MIN - 1);
		expect(run).toHaveBeenCalledTimes(1);
		await vi.advanceTimersByTimeAsync(1);
		expect(run).toHaveBeenCalledTimes(2);
	});

	it('schedules the first run once, however many polls succeed', async () => {
		on();
		const run = vi.fn(async () => {});
		startEditor(run);
		for (let i = 0; i < 5; i++) editorStatesOk();
		await vi.advanceTimersByTimeAsync(MIN);
		expect(run).toHaveBeenCalledTimes(1);
	});

	it('never starts a second run while one is still going', async () => {
		on({ editorMinutes: 5 });
		let release: () => void = () => {};
		const run = vi.fn(() => new Promise<void>((r) => (release = r)));
		startEditor(run);
		editorStatesOk();
		await vi.advanceTimersByTimeAsync(MIN);
		expect(run).toHaveBeenCalledTimes(1);
		await vi.advanceTimersByTimeAsync(20 * MIN); // four intervals pass
		expect(run).toHaveBeenCalledTimes(1);
		release();
		await vi.advanceTimersByTimeAsync(0);
		await vi.advanceTimersByTimeAsync(5 * MIN);
		expect(run).toHaveBeenCalledTimes(2);
	});

	it('survives a run that throws', async () => {
		on({ editorMinutes: 5 });
		const run = vi.fn(async () => {
			throw new Error('boom');
		});
		startEditor(run);
		editorStatesOk();
		await vi.advanceTimersByTimeAsync(MIN + 5 * MIN);
		expect(run).toHaveBeenCalledTimes(2);
	});

	it('stops cleanly: no timer left and nothing runs after', async () => {
		on();
		const run = vi.fn(async () => {});
		startEditor(run);
		editorStatesOk();
		await vi.advanceTimersByTimeAsync(MIN);
		stopEditor();
		expect(vi.getTimerCount()).toBe(0);
		expect(editorArmed()).toBe(false);
		await vi.advanceTimersByTimeAsync(120 * MIN);
		expect(run).toHaveBeenCalledTimes(1);
	});

	it('stops when it is stopped before the first run', async () => {
		on();
		const run = vi.fn(async () => {});
		startEditor(run);
		editorStatesOk();
		stopEditor();
		expect(vi.getTimerCount()).toBe(0);
		await vi.advanceTimersByTimeAsync(10 * MIN);
		expect(run).not.toHaveBeenCalled();
	});

	it('a second start does not double the timers', async () => {
		on({ editorMinutes: 5 });
		const run = vi.fn(async () => {});
		startEditor(run);
		startEditor(run);
		editorStatesOk();
		await vi.advanceTimersByTimeAsync(MIN + 5 * MIN);
		expect(run).toHaveBeenCalledTimes(2);
	});

	it('never keeps the process alive: the timers are unref\'d', async () => {
		on({ editorMinutes: 5 });
		const set = vi.spyOn(globalThis, 'setTimeout');
		const every = vi.spyOn(globalThis, 'setInterval');
		startEditor(vi.fn(async () => {}));
		editorStatesOk();
		await vi.advanceTimersByTimeAsync(MIN);
		const timers = [...set.mock.results, ...every.mock.results].map((r) => r.value as { hasRef?: () => boolean });
		expect(timers.length).toBeGreaterThanOrEqual(2);
		for (const t of timers) expect(t.hasRef?.()).toBe(false);
	});

	it('lets a test set the delay and the interval by environment variables, never by an option', async () => {
		process.env.SIDEBOARD_EDITOR_FIRST_MS = '100';
		process.env.SIDEBOARD_EDITOR_INTERVAL_MS = '250';
		on({ editorMinutes: 120 });
		const run = vi.fn(async () => {});
		startEditor(run);
		editorStatesOk();
		await vi.advanceTimersByTimeAsync(100);
		expect(run).toHaveBeenCalledTimes(1);
		await vi.advanceTimersByTimeAsync(250);
		expect(run).toHaveBeenCalledTimes(2);
	});

	it('ignores a variable that is not a positive whole number', async () => {
		process.env.SIDEBOARD_EDITOR_FIRST_MS = '-5';
		process.env.SIDEBOARD_EDITOR_INTERVAL_MS = 'soon';
		on({ editorMinutes: 10 });
		const run = vi.fn(async () => {});
		startEditor(run);
		editorStatesOk();
		await vi.advanceTimersByTimeAsync(MIN);
		expect(run).toHaveBeenCalledTimes(1);
		await vi.advanceTimersByTimeAsync(10 * MIN);
		expect(run).toHaveBeenCalledTimes(2);
	});
});

describe('started and stopped with the pollers', () => {
	function fakeHa() {
		vi.stubGlobal(
			'fetch',
			vi.fn(async (input: string | URL | Request) => {
				const url = String(input);
				if (url.includes('/api/states')) return new Response(JSON.stringify([haState('sensor.test_kitchen_temperature', '68')]), { status: 200 });
				return new Response('[]', { status: 200 });
			})
		);
		process.env.HA_LL_ACCESS_TOKEN = 'test-token';
		process.env.HA_URL = 'http://ha.test:8123';
	}

	it('a good states poll arms the first run', async () => {
		on();
		fakeHa();
		const run = vi.fn(async () => {});
		startEditor(run);
		await pollStates();
		await vi.advanceTimersByTimeAsync(MIN);
		expect(run).toHaveBeenCalledTimes(1);
	});

	it('a failed states poll does not', async () => {
		on();
		vi.stubGlobal('fetch', vi.fn(async () => new Response('nope', { status: 500 })));
		const run = vi.fn(async () => {});
		startEditor(run);
		await expect(pollStates()).rejects.toThrow();
		await vi.advanceTimersByTimeAsync(10 * MIN);
		expect(run).not.toHaveBeenCalled();
	});

	it('startPolling arms it and stopPolling clears it', async () => {
		on();
		fakeHa();
		const first = startPolling();
		expect(editorArmed()).toBe(true);
		await vi.advanceTimersByTimeAsync(0);
		await first;
		stopPolling();
		expect(editorArmed()).toBe(false);
		expect(vi.getTimerCount()).toBe(0);
	});

	it('startPolling with the mode off arms nothing', async () => {
		setup({ now: '2026-03-11T19:00:00Z' });
		fakeHa();
		await startPolling();
		expect(editorArmed()).toBe(false);
		stopPolling();
	});
});
