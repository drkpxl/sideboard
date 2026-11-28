import type { RequestHandler } from './$types';
import { addClient, MAX_BACKLOG_FRAMES } from '#lib/server/sse.ts';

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
			const end = () => {
				if (closed) return;
				closed = true;
				controller.close();
			};
			remove = addClient({
				write: (frame) => {
					if (closed) throw new Error('stream closed');
					// A client that stopped reading but keeps the socket open: stop queueing for it.
					const room = controller.desiredSize;
					if (room !== null && room < -MAX_BACKLOG_FRAMES) {
						end();
						throw new Error('stream backlog');
					}
					controller.enqueue(enc.encode(frame));
				},
				close: end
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
