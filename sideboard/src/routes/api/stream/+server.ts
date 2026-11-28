import type { RequestHandler } from './$types';
import { addClient } from '#lib/server/sse.ts';

/**
 * Server-sent events: the current viewmodel on connect, then one frame after
 * every poll, plus a comment keepalive every 30 seconds (see `sse.ts`).
 * The client is removed from the hub when the connection closes.
 */
export const GET: RequestHandler = ({ request }) => {
	const enc = new TextEncoder();
	let remove: (() => void) | null = null;
	let closed = false;

	const stream = new ReadableStream<Uint8Array>({
		start(controller) {
			remove = addClient({
				write: (frame) => controller.enqueue(enc.encode(frame)),
				close: () => {
					if (closed) return;
					closed = true;
					controller.close();
				}
			});
			// Belt and braces: the abort signal also means the client is gone.
			request.signal.addEventListener(
				'abort',
				() => {
					closed = true;
					remove?.();
				},
				{ once: true }
			);
		},
		cancel() {
			closed = true;
			remove?.();
		}
	});

	return new Response(stream, {
		headers: {
			'Content-Type': 'text/event-stream',
			'Cache-Control': 'no-cache',
			Connection: 'keep-alive'
		}
	});
};
