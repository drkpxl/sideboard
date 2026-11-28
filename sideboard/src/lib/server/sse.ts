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
		} catch {
			drop(sink);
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
