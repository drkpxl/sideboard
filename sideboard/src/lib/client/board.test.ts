import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Viewmodel } from '#lib/types.ts';

/**
 * The viewmodel store and its one event stream, with a stub EventSource that records every instance
 * and fake timers. Every test loads a fresh module instance, which is what a page reload is.
 */

class FakeES {
	static CONNECTING = 0;
	static OPEN = 1;
	static CLOSED = 2;
	static all: FakeES[] = [];
	url: string;
	readyState = FakeES.CONNECTING;
	closed = false;
	onopen: (() => void) | null = null;
	onmessage: ((ev: { data: string }) => void) | null = null;
	onerror: (() => void) | null = null;
	constructor(url: string) {
		this.url = url;
		FakeES.all.push(this);
	}
	close(): void {
		this.closed = true;
		this.readyState = FakeES.CLOSED;
	}
	/** What the test does to simulate the network. */
	open(): void {
		this.readyState = FakeES.OPEN;
		this.onopen?.();
	}
	send(data: unknown): void {
		this.onmessage?.({ data: typeof data === 'string' ? data : JSON.stringify(data) });
	}
	fail(state: number): void {
		this.readyState = state;
		this.onerror?.();
	}
}

const live = () => FakeES.all.filter((e) => !e.closed);

function frame(generatedAt: string | undefined, tag = 'x'): unknown {
	return { generatedAt, tag };
}

const LOADED = { generatedAt: '2026-03-11T19:00:00.000Z', tag: 'loaded' } as unknown as Viewmodel;
const tagOf = (v: Viewmodel) => (v as unknown as { tag: string }).tag;

type BoardModule = typeof import('./board.svelte.ts');
async function load(): Promise<BoardModule> {
	vi.resetModules();
	return await import('./board.svelte.ts');
}

beforeEach(() => {
	vi.useFakeTimers();
	vi.setSystemTime(new Date('2026-03-11T19:00:05.000Z'));
	FakeES.all = [];
	(globalThis as Record<string, unknown>).EventSource = FakeES;
});
afterEach(() => {
	vi.clearAllTimers();
	vi.useRealTimers();
	delete (globalThis as Record<string, unknown>).EventSource;
});

describe('Board: frames', () => {
	it('start opens exactly one stream at /api/stream and marks page load as fresh data', async () => {
		const { createBoard } = await load();
		const board = createBoard(() => LOADED);
		expect(board.lastDataAt).toBeNull();
		expect(board.lastDataMono).toBeNull();
		board.start();
		expect(FakeES.all).toHaveLength(1);
		expect(FakeES.all[0].url).toBe('/api/stream');
		expect(board.lastDataAt).toBe(Date.now());
		expect(board.lastDataMono).toBe(performance.now());
		board.start(); // a second start does not open a second stream
		expect(FakeES.all).toHaveLength(1);
		board.stop();
	});

	it('a frame without generatedAt is ignored, so is junk', async () => {
		const { createBoard } = await load();
		const board = createBoard(() => LOADED);
		board.start();
		const es = FakeES.all[0];
		es.open();
		const at = board.lastDataAt;
		const mono = board.lastDataMono;
		await vi.advanceTimersByTimeAsync(1000);
		es.send(frame(undefined, 'no stamp'));
		es.send('not json');
		es.send('null');
		expect(tagOf(board.vm)).toBe('loaded');
		expect(board.lastDataAt).toBe(at);
		expect(board.lastDataMono).toBe(mono);
		board.stop();
	});

	it('a frame updates vm and the last-data values; an older frame does not replace a newer page', async () => {
		const { createBoard } = await load();
		const board = createBoard(() => LOADED);
		board.start();
		const es = FakeES.all[0];
		es.open();
		expect(board.streamOpenedAt).toBe(Date.now());
		await vi.advanceTimersByTimeAsync(3000);
		es.send(frame('2026-03-11T19:00:08.000Z', 'fresh'));
		expect(tagOf(board.vm)).toBe('fresh');
		expect(board.lastDataAt).toBe(Date.now());
		expect(board.lastDataMono).toBe(performance.now());
		// A frame stamped before the server-rendered one still counts as data, but the page's vm wins.
		const newer = { generatedAt: '2026-03-11T19:10:00.000Z', tag: 'newer page' } as unknown as Viewmodel;
		const board2 = createBoard(() => newer);
		board2.start();
		FakeES.all[1].send(frame('2026-03-11T19:00:08.000Z', 'older'));
		expect(tagOf(board2.vm)).toBe('newer page');
		board.stop();
		board2.stop();
	});
});

describe('Board: reconnect', () => {
	it('an error on a CLOSED stream opens exactly one new stream after 5 seconds, not before', async () => {
		const { createBoard } = await load();
		const board = createBoard(() => LOADED);
		board.start();
		FakeES.all[0].open();
		FakeES.all[0].fail(FakeES.CLOSED);
		expect(board.streamOpenedAt).toBeNull();
		await vi.advanceTimersByTimeAsync(4999);
		expect(FakeES.all).toHaveLength(1);
		await vi.advanceTimersByTimeAsync(1);
		expect(FakeES.all).toHaveLength(2);
		expect(FakeES.all[0].closed).toBe(true);
		expect(live()).toHaveLength(1);
		await vi.advanceTimersByTimeAsync(60_000);
		expect(FakeES.all).toHaveLength(2);
		board.stop();
	});

	it('an error while CONNECTING opens nothing: the browser is retrying by itself', async () => {
		const { createBoard } = await load();
		const board = createBoard(() => LOADED);
		board.start();
		FakeES.all[0].fail(FakeES.CONNECTING);
		await vi.advanceTimersByTimeAsync(60_000);
		expect(FakeES.all).toHaveLength(1);
		expect(live()).toHaveLength(1);
		expect(vi.getTimerCount()).toBe(0);
		board.stop();
	});

	it('repeated CLOSED errors never leave two timers or two live streams', async () => {
		const { createBoard } = await load();
		const board = createBoard(() => LOADED);
		board.start();
		const first = FakeES.all[0];
		first.fail(FakeES.CLOSED);
		first.fail(FakeES.CLOSED); // a stale handler firing again
		first.fail(FakeES.CLOSED);
		expect(vi.getTimerCount()).toBe(1);
		await vi.advanceTimersByTimeAsync(5000);
		expect(FakeES.all).toHaveLength(2);
		expect(live()).toHaveLength(1);
		// The new stream fails too, and again and again.
		for (let i = 0; i < 4; i++) {
			const es = FakeES.all[FakeES.all.length - 1];
			es.fail(FakeES.CLOSED);
			es.fail(FakeES.CLOSED);
			expect(vi.getTimerCount()).toBe(1);
			expect(live()).toHaveLength(0);
			await vi.advanceTimersByTimeAsync(5000);
			expect(live()).toHaveLength(1);
			expect(vi.getTimerCount()).toBe(0);
		}
		expect(FakeES.all).toHaveLength(6);
		board.stop();
		expect(live()).toHaveLength(0);
		expect(vi.getTimerCount()).toBe(0);
	});

	it('stop closes the stream and leaves no timer, also with a retry pending', async () => {
		const { createBoard } = await load();
		const board = createBoard(() => LOADED);
		const stop = board.start();
		stop();
		expect(FakeES.all[0].closed).toBe(true);
		await vi.advanceTimersByTimeAsync(300_000);
		expect(FakeES.all).toHaveLength(1);

		const again = createBoard(() => LOADED);
		again.start();
		FakeES.all[1].fail(FakeES.CLOSED);
		expect(vi.getTimerCount()).toBe(1);
		again.stop();
		expect(vi.getTimerCount()).toBe(0);
		await vi.advanceTimersByTimeAsync(300_000);
		expect(FakeES.all).toHaveLength(2);
		expect(live()).toHaveLength(0);
	});

	it('a stopped stream whose handlers fire later does nothing', async () => {
		const { createBoard } = await load();
		const board = createBoard(() => LOADED);
		board.start();
		const es = FakeES.all[0];
		board.stop();
		es.onerror = () => {};
		board.stop();
		await vi.advanceTimersByTimeAsync(10_000);
		expect(FakeES.all).toHaveLength(1);
	});
});

describe('Board: stale check', () => {
	it('replaces the stream after more than 90 seconds without a frame, once per call', async () => {
		const { createBoard, OFFLINE_AFTER_MS } = await load();
		expect(OFFLINE_AFTER_MS).toBe(90_000);
		const board = createBoard(() => LOADED);
		board.start();
		const first = FakeES.all[0];
		first.open();
		await vi.advanceTimersByTimeAsync(90_000);
		board.check(performance.now()); // exactly 90 s: not yet
		expect(FakeES.all).toHaveLength(1);
		await vi.advanceTimersByTimeAsync(1);
		board.check(performance.now());
		expect(FakeES.all).toHaveLength(2);
		expect(first.closed).toBe(true);
		expect(live()).toHaveLength(1);
		expect(board.streamOpenedAt).toBeNull();
		// Another call with frames still missing replaces it once more, never two at a time.
		await vi.advanceTimersByTimeAsync(15_000);
		board.check(performance.now());
		expect(FakeES.all).toHaveLength(3);
		expect(live()).toHaveLength(1);
		board.stop();
	});

	it('does nothing while frames are fresh', async () => {
		const { createBoard } = await load();
		const board = createBoard(() => LOADED);
		board.start();
		FakeES.all[0].open();
		for (let i = 0; i < 10; i++) {
			await vi.advanceTimersByTimeAsync(60_000);
			FakeES.all[0].send(frame(`2026-03-11T19:${String(10 + i).padStart(2, '0')}:00.000Z`));
			board.check(performance.now());
		}
		expect(FakeES.all).toHaveLength(1);
		await vi.advanceTimersByTimeAsync(89_000);
		board.check(performance.now());
		expect(FakeES.all).toHaveLength(1);
		board.stop();
	});

	it('does nothing after stop, or before start', async () => {
		const { createBoard } = await load();
		const board = createBoard(() => LOADED);
		board.check(performance.now() + 1_000_000);
		expect(FakeES.all).toHaveLength(0);
		board.start();
		board.stop();
		board.check(performance.now() + 1_000_000);
		await vi.advanceTimersByTimeAsync(300_000);
		board.check(performance.now());
		expect(FakeES.all).toHaveLength(1);
		expect(vi.getTimerCount()).toBe(0);
	});

	it('a wall-clock jump alone does not make it stale', async () => {
		const { createBoard } = await load();
		const board = createBoard(() => LOADED);
		board.start();
		FakeES.all[0].open();
		await vi.advanceTimersByTimeAsync(10_000);
		const mono = performance.now();
		vi.setSystemTime(Date.now() + 6 * 3600_000); // the device clock steps forward six hours
		expect(performance.now()).toBe(mono); // the monotonic clock did not move
		board.check(performance.now());
		expect(FakeES.all).toHaveLength(1);
		vi.setSystemTime(Date.now() - 12 * 3600_000); // and back
		board.check(performance.now());
		expect(FakeES.all).toHaveLength(1);
		board.stop();
	});

	it('a stale stream recovers: the next frame resets the check', async () => {
		const { createBoard } = await load();
		const board = createBoard(() => LOADED);
		board.start();
		await vi.advanceTimersByTimeAsync(95_000);
		board.check(performance.now());
		expect(FakeES.all).toHaveLength(2);
		FakeES.all[1].open();
		FakeES.all[1].send(frame('2026-03-11T19:05:00.000Z', 'back'));
		board.check(performance.now());
		expect(FakeES.all).toHaveLength(2);
		expect(tagOf(board.vm)).toBe('back');
		board.stop();
	});
});
