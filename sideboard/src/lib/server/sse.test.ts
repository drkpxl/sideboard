import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_CLIENTS, addClient, broadcast, clientCount, closeAll, dataFrame } from '#lib/server/sse.ts';
import { S } from '#lib/server/state.ts';
import { setup, teardown } from '#lib/server/test-helpers.ts';
import { getViewmodelJson } from '#lib/server/viewmodel.ts';

beforeEach(() => {
	setup({ now: '2026-03-11T19:00:00Z' });
	closeAll();
	vi.useFakeTimers();
});
afterEach(() => {
	closeAll();
	vi.useRealTimers();
	teardown();
});

function sink() {
	const frames: string[] = [];
	let closed = 0;
	return {
		frames,
		closedCount: () => closed,
		s: { write: (f: string) => void frames.push(f), close: () => void closed++ }
	};
}

describe('sse hub', () => {
	it('sends the current viewmodel on connect, then one frame per broadcast', () => {
		const a = sink();
		addClient(a.s);
		expect(a.frames).toHaveLength(1);
		expect(a.frames[0]).toBe(dataFrame(getViewmodelJson()));
		expect(a.frames[0].startsWith('data: {')).toBe(true);
		expect(a.frames[0].endsWith('\n\n')).toBe(true);
		S.haOk = true;
		broadcast();
		expect(a.frames).toHaveLength(2);
		expect(JSON.parse(a.frames[1].slice(6)).haOk).toBe(true);
	});

	it('removes a client when asked, and sends it nothing more', () => {
		const a = sink();
		const remove = addClient(a.s);
		expect(clientCount()).toBe(1);
		remove();
		expect(clientCount()).toBe(0);
		broadcast();
		expect(a.frames).toHaveLength(1);
	});

	it('drops a client whose write throws', () => {
		addClient({
			write: () => {
				if (S.haOk) throw new Error('gone');
			},
			close: () => {}
		});
		expect(clientCount()).toBe(1);
		S.haOk = true;
		broadcast();
		expect(clientCount()).toBe(0);
	});

	it('sends a comment keepalive every 30 seconds while clients are connected', () => {
		const a = sink();
		addClient(a.s);
		vi.advanceTimersByTime(29_999);
		expect(a.frames).toHaveLength(1);
		vi.advanceTimersByTime(1);
		expect(a.frames[1]).toBe(': keepalive\n\n');
		vi.advanceTimersByTime(30_000);
		expect(a.frames[2]).toBe(': keepalive\n\n');
	});

	it('stops the keepalive timer when the last client leaves', () => {
		const remove = addClient(sink().s);
		expect(vi.getTimerCount()).toBe(1);
		remove();
		expect(vi.getTimerCount()).toBe(0);
	});

	it('closeAll ends every stream and clears the timer', () => {
		const a = sink();
		const b = sink();
		addClient(a.s);
		addClient(b.s);
		closeAll();
		expect(a.closedCount()).toBe(1);
		expect(b.closedCount()).toBe(1);
		expect(clientCount()).toBe(0);
		expect(vi.getTimerCount()).toBe(0);
	});
});

describe('R11 S2: the hub is capped at 20 clients', () => {
	it('a 21st connection closes the oldest and keeps the count at 20', () => {
		const sinks = Array.from({ length: MAX_CLIENTS + 1 }, () => sink());
		expect(MAX_CLIENTS).toBe(20);
		sinks.slice(0, MAX_CLIENTS).forEach((k) => addClient(k.s));
		expect(clientCount()).toBe(20);
		expect(sinks.slice(0, MAX_CLIENTS).map((k) => k.closedCount())).toEqual(Array(20).fill(0));
		addClient(sinks[20].s);
		expect(clientCount()).toBe(20);
		expect(sinks[0].closedCount()).toBe(1);
		expect(sinks[1].closedCount()).toBe(0);
		// The closed one gets no more frames; the new one does.
		broadcast();
		expect(sinks[0].frames).toHaveLength(1);
		expect(sinks[20].frames).toHaveLength(2);
	});

	it('22 connections in a row leave the 20 newest', () => {
		const sinks = Array.from({ length: 22 }, () => sink());
		sinks.forEach((k) => addClient(k.s));
		expect(clientCount()).toBe(20);
		expect(sinks.map((k) => k.closedCount())).toEqual([...Array(2).fill(1), ...Array(20).fill(0)]);
	});

	it('a sink whose close throws is still dropped to make room', () => {
		addClient({ write: () => {}, close: () => { throw new Error('already closed'); } });
		for (let i = 0; i < MAX_CLIENTS; i++) addClient(sink().s);
		expect(clientCount()).toBe(20);
	});
});
