import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addClient, broadcast, clientCount, closeAll, dataFrame } from '#lib/server/sse.ts';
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
