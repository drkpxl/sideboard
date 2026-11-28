/**
 * The server-sent events hub. One viewmodel frame per poll to every
 * connected client, a comment-only keepalive every 30 seconds so a kiosk
 * WebView or a proxy never idles the stream out.
 */

import { getViewmodelJson, refreshViewmodel } from '#lib/server/viewmodel.ts';

export interface SseSink {
	/** Write a raw SSE frame (already terminated by a blank line). */
	write(frame: string): void;
	/** End the stream. */
	close(): void;
}

const KEEPALIVE_MS = 30000;

/** At most this many streams at once: a new one past the cap closes the oldest. */
export const MAX_CLIENTS = 20;

/**
 * A stream that has this many frames queued unread, beyond the one in flight, is a client that
 * stopped reading with the socket still open: it is closed and dropped. Compared with the
 * stream's `desiredSize` (default strategy: one chunk of room, so `-4` is five frames waiting).
 */
export const MAX_BACKLOG_FRAMES = 4;

const clients = new Set<SseSink>();
let keepaliveTimer: ReturnType<typeof setInterval> | null = null;

function drop(sink: SseSink): void {
	clients.delete(sink);
	if (clients.size === 0 && keepaliveTimer) {
		clearInterval(keepaliveTimer);
		keepaliveTimer = null;
	}
}

function send(frame: string): void {
	for (const sink of [...clients]) {
		try {
			sink.write(frame);
		} catch (err) {
			drop(sink);
			// A client that went away, or one that stopped reading (see MAX_BACKLOG_FRAMES).
			console.log(`sse: dropped a client (${(err as Error).message}), ${clients.size} left`);
		}
	}
}

export function dataFrame(json: string): string {
	return `data: ${json}\n\n`;
}

/**
 * Register a client and send it the current viewmodel straight away.
 * Returns the function that removes it: call it when the connection closes.
 */
export function addClient(sink: SseSink): () => void {
	// Cap the hub: the oldest stream makes room for the new one.
	while (clients.size >= MAX_CLIENTS) {
		const oldest = clients.values().next().value as SseSink;
		try {
			oldest.close();
		} catch {
			/* already closed */
		}
		drop(oldest);
		console.log(`sse: ${MAX_CLIENTS} clients already connected, closed the oldest`);
	}
	clients.add(sink);
	if (!keepaliveTimer) {
		keepaliveTimer = setInterval(() => send(': keepalive\n\n'), KEEPALIVE_MS);
		(keepaliveTimer as unknown as { unref?: () => void }).unref?.();
	}
	try {
		sink.write(dataFrame(getViewmodelJson()));
	} catch {
		drop(sink);
	}
	return () => drop(sink);
}

/** Rebuild the viewmodel and push it to every client. A failed build keeps the last one. */
export function broadcast(): void {
	const json = refreshViewmodel();
	if (json === null) return;
	send(dataFrame(json));
}

export function clientCount(): number {
	return clients.size;
}

/** End every stream and stop the keepalive: used on shutdown. */
export function closeAll(): void {
	for (const sink of [...clients]) {
		try {
			sink.close();
		} catch {
			/* already closed */
		}
	}
	clients.clear();
	if (keepaliveTimer) {
		clearInterval(keepaliveTimer);
		keepaliveTimer = null;
	}
}
