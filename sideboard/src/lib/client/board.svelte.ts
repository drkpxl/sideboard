/**
 * The viewmodel store and the one event stream.
 *
 * API (see `createBoard`, `setBoard`, `getBoard`):
 *
 *   board.vm              Viewmodel   always complete. The newest of the server-rendered
 *                                     `data.vm` and the last stream frame (by `generatedAt`).
 *   board.lastDataAt      number|null epoch ms of the last stream frame, or of page load until
 *                                     the first frame arrives. Null before mount (server render).
 *   board.streamOpenedAt  number|null epoch ms of the latest `open` of the stream. Null before the
 *                                     first open and while the stream is down after an error, so
 *                                     `Date.now() - board.streamOpenedAt` is how long it has stayed open.
 *   board.start()         opens the single `EventSource('/api/stream')`; returns a stop function.
 *   board.stop()          closes it.
 *
 * The store lives in Svelte context, not in module state, so a server render
 * never shares it between requests. The root layout creates it and starts the
 * stream; every page and component reads it with `getBoard()`.
 */
import { getContext, setContext } from 'svelte';
import type { Viewmodel } from '#lib/types.ts';

const KEY = Symbol('sideboard.board');

export class Board {
	/** Latest frame from the stream. Client only. */
	#received = $state<Viewmodel | null>(null);
	#loaded: () => Viewmodel;
	#source: EventSource | null = null;

	lastDataAt = $state<number | null>(null);
	streamOpenedAt = $state<number | null>(null);

	/** @param loaded returns the server-rendered viewmodel of the current page (`data.vm`). */
	constructor(loaded: () => Viewmodel) {
		this.#loaded = loaded;
	}

	get vm(): Viewmodel {
		const loaded = this.#loaded();
		const got = this.#received;
		// ISO strings in one format compare in time order.
		return got !== null && got.generatedAt >= loaded.generatedAt ? got : loaded;
	}

	start(): () => void {
		if (this.#source === null) {
			// Page load counts as fresh data: the server rendered it just now.
			this.lastDataAt = Date.now();
			const es = new EventSource('/api/stream');
			es.onopen = () => {
				this.streamOpenedAt = Date.now();
			};
			es.onmessage = (ev) => {
				try {
					const next = JSON.parse(ev.data) as Viewmodel;
					if (next && next.generatedAt) {
						this.#received = next;
						this.lastDataAt = Date.now();
					}
				} catch {
					/* malformed frame: ignore */
				}
			};
			// EventSource reconnects by itself. Until it does, the stream is not open.
			es.onerror = () => {
				this.streamOpenedAt = null;
			};
			this.#source = es;
		}
		return () => this.stop();
	}

	stop(): void {
		if (this.#source !== null) {
			this.#source.close();
			this.#source = null;
		}
	}
}

export function createBoard(loaded: () => Viewmodel): Board {
	return new Board(loaded);
}

export function setBoard(board: Board): Board {
	return setContext(KEY, board);
}

/** The app's one store. Call during component initialisation. */
export function getBoard(): Board {
	return getContext<Board>(KEY);
}
