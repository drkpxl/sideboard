import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GET as getStream } from '../../routes/api/stream/+server.ts';
import { GET as getViewmodel } from '../../routes/api/viewmodel/+server.ts';
import { load } from '../../routes/+layout.server.ts';
import { MAX_BACKLOG_FRAMES, MAX_CLIENTS, broadcast, clientCount, closeAll } from '#lib/server/sse.ts';
import { S } from '#lib/server/state.ts';
import { setup, teardown } from '#lib/server/test-helpers.ts';
import { refreshViewmodel } from '#lib/server/viewmodel.ts';
import type { Viewmodel } from '#lib/types.ts';

beforeEach(() => {
	closeAll();
	setup({ now: '2026-03-11T19:00:00Z' });
});
afterEach(() => {
	closeAll();
	teardown();
});

// The handlers only read `request`; the rest of the event is not needed here.
const event = (url = 'http://127.0.0.1/x') => ({ request: new Request(url) }) as never;

describe('GET /api/viewmodel', () => {
	it('answers 503 with {} until the first round of every poller has settled', async () => {
		const res = await getViewmodel(event());
		expect(res.status).toBe(503);
		expect(await res.text()).toBe('{}');
	});

	it('answers 200 with the current viewmodel once ready', async () => {
		S.ready = true;
		S.haOk = true;
		refreshViewmodel();
		const res = await getViewmodel(event());
		expect(res.status).toBe(200);
		expect(res.headers.get('content-type')).toBe('application/json');
		const vm = (await res.json()) as Viewmodel;
		expect(vm.haOk).toBe(true);
		expect(Object.keys(vm)).toContain('screen');
	});
});

describe('GET /api/stream', () => {
	it('is an event stream whose first frame is the current viewmodel', async () => {
		const res = await getStream(event());
		expect(res.headers.get('content-type')).toBe('text/event-stream');
		expect(res.headers.get('cache-control')).toBe('no-cache');
		const reader = res.body!.getReader();
		const first = await reader.read();
		const text = new TextDecoder().decode(first.value);
		expect(text.startsWith('data: {')).toBe(true);
		expect(text.endsWith('\n\n')).toBe(true);
		expect(JSON.parse(text.slice(6)).tz).toBe('America/Denver');
		expect(clientCount()).toBe(1);
		await reader.cancel();
		expect(clientCount()).toBe(0);
	});

	it('removes the client when the request is aborted', async () => {
		const ac = new AbortController();
		const res = await getStream({ request: new Request('http://127.0.0.1/x', { signal: ac.signal }) } as never);
		const reader = res.body!.getReader();
		await reader.read();
		expect(clientCount()).toBe(1);
		ac.abort();
		expect(clientCount()).toBe(0);
		await reader.cancel().catch(() => {});
	});

	it('closeAll ends an open stream', async () => {
		const res = await getStream(event());
		const reader = res.body!.getReader();
		await reader.read();
		closeAll();
		const next = await reader.read();
		expect(next.done).toBe(true);
	});
});

describe('+layout.server load', () => {
	it('returns a complete viewmodel with haOk false before any poll', async () => {
		const data = (await load({} as never)) as { vm: Viewmodel };
		expect(data.vm.haOk).toBe(false);
		expect(Object.keys(data.vm)).toEqual(
			expect.arrayContaining(['tz', 'strings', 'morning', 'evening', 'night', 'ambient', 'tiers', 'screen', 'layout'])
		);
		expect(data.vm.screen).toBe('ambient');
	});
});

describe('R11 S2: a client that stops reading is dropped', () => {
	it('closes the stream and drops the sink once the backlog passes the bound', async () => {
		const res = await getStream(event());
		expect(clientCount()).toBe(1);
		// Never read: every broadcast queues one more frame.
		for (let i = 0; i < MAX_BACKLOG_FRAMES; i++) broadcast();
		expect(clientCount()).toBe(1); // within the bound
		for (let i = 0; i < 4; i++) broadcast();
		expect(clientCount()).toBe(0);
		// The stream ends after the queued frames: bounded, not growing.
		const reader = res.body!.getReader();
		let frames = 0;
		for (;;) {
			const r = await reader.read();
			if (r.done) break;
			frames++;
		}
		expect(frames).toBeGreaterThan(0);
		expect(frames).toBeLessThanOrEqual(MAX_BACKLOG_FRAMES + 3);
		// More broadcasts add nothing.
		broadcast();
		expect(clientCount()).toBe(0);
	});

	it('keeps a client that reads', async () => {
		const res = await getStream(event());
		const reader = res.body!.getReader();
		await reader.read();
		for (let i = 0; i < 30; i++) {
			broadcast();
			await reader.read();
		}
		expect(clientCount()).toBe(1);
		await reader.cancel();
		expect(clientCount()).toBe(0);
	});

	it('the 21st stream closes the oldest one', async () => {
		const streams = [];
		for (let i = 0; i < MAX_CLIENTS + 1; i++) streams.push(await getStream(event()));
		expect(clientCount()).toBe(MAX_CLIENTS);
		const oldest = streams[0].body!.getReader();
		await oldest.read(); // its first frame
		expect((await oldest.read()).done).toBe(true);
		const newest = streams[MAX_CLIENTS].body!.getReader();
		expect((await newest.read()).done).toBe(false);
	});
});
