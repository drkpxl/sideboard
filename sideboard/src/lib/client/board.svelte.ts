/**
 * The viewmodel store and the one event stream.
 *
 * API (see `createBoard`, `setBoard`, `getBoard`):
 *
 *   board.vm              Viewmodel   always complete. The newest of the server-rendered
 *                                     `data.vm` and the last stream frame (by `generatedAt`).
 *   board.lastDataAt      number|null epoch ms of the last stream frame, or of page load until
 *                                     the first frame arrives. Null before mount (server render).
 *   board.lastDataMono   number|null performance.now() of the last stream frame (or page load). The
 *                                     90 second offline rule uses it, never the wall clock.
 *   board.streamOpenedAt  number|null epoch ms of the latest `open` of the stream. Null before the
 *                                     first open and while the stream is down after an error, so
 *                                     `Date.now() - board.streamOpenedAt` is how long it has stayed open.
 *   board.start()         opens the single `EventSource('/api/stream')`; returns a stop function.
 *                         A stream the browser gave up on (readyState CLOSED) is replaced after 5 s,
 *                         until one opens.
 *   board.check(nowMono)  called on each clock tick: when offline by the 90 second rule, replaces the
 *                         stream (at most once per tick), so a half-open connection recovers.
 *   board.stop()          closes it and cancels a pending retry.
 *
 * The store lives in Svelte context, not in module state, so a server render
 * never shares it between requests. The root layout creates it and starts the
 * stream; every page and component reads it with `getBoard()`.
 */
import { getContext, setContext } from 'svelte';
import type { Viewmodel } from '#lib/types.ts';

const KEY = Symbol('sideboard.board');

/** No frame for this long means offline (D16). Measured on the monotonic clock. */
export const OFFLINE_AFTER_MS = 90_000;
/** Wait before opening a new stream after the browser gave up on the old one. */
const RETRY_MS = 5_000;

export class Board {
	/** Latest frame from the stream. Client only. Frames are replaced whole, never mutated. */
	#received = $state.raw<Viewmodel | null>(null);
	#loaded: () => Viewmodel;
	#source: EventSource | null = null;
	#retry: ReturnType<typeof setTimeout> | null = null;

	lastDataAt = $state<number | null>(null);
	/**
	 * `performance.now()` at the last stream frame, or at page load until the first frame. The 90
	 * second offline rule uses this, not the wall clock: a device clock that steps must not look
	 * like a silent stream. Null before mount.
	 */
	lastDataMono = $state<number | null>(null);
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
		if (this.#source === null && this.#retry === null) {
			// Page load counts as fresh data: the server rendered it just now.
			this.lastDataAt = Date.now();
			this.lastDataMono = performance.now();
			this.#connect();
		}
		return () => this.stop();
	}

	/**
	 * Called once per clock tick with `performance.now()`. When the board is offline by the 90
	 * second rule, replace the stream: a half-open connection (Wi-Fi dropped) raises no error and
	 * is never replaced by the browser. At most one new stream per tick, until frames return.
	 */
	check(nowMono: number): void {
		if (this.#source === null && this.#retry === null) return; // stopped
		const at = this.lastDataMono;
		if (at !== null && nowMono - at > OFFLINE_AFTER_MS) this.#connect();
	}

	/** Open the one stream, closing any older one and any pending retry first. */
	#connect(): void {
		this.#clearRetry();
		const old = this.#source;
		if (old !== null) {
			old.onopen = old.onmessage = old.onerror = null;
			old.close();
		}
		this.streamOpenedAt = null;
		const es = new EventSource('/api/stream');
		es.onopen = () => {
			if (this.#source === es) this.streamOpenedAt = Date.now();
		};
		es.onmessage = (ev) => {
			if (this.#source !== es) return;
			try {
				const next = JSON.parse(ev.data) as Viewmodel;
				if (next && next.generatedAt) {
					this.#received = next;
					this.lastDataAt = Date.now();
					this.lastDataMono = performance.now();
				}
			} catch {
				/* malformed frame: ignore */
			}
		};
		es.onerror = () => {
			if (this.#source !== es) return;
			this.streamOpenedAt = null;
			// A CONNECTING stream is the browser retrying by itself. A CLOSED one (a 502 or 503 from
			// a proxy, a wrong content type) is never retried: open a new one in 5 seconds, and again
			// until one opens.
			if (es.readyState === EventSource.CLOSED) {
				es.close();
				this.#source = null;
				this.#retry = setTimeout(() => {
					this.#retry = null;
					this.#connect();
				}, RETRY_MS);
			}
		};
		this.#source = es;
	}

	#clearRetry(): void {
		if (this.#retry !== null) {
			clearTimeout(this.#retry);
			this.#retry = null;
		}
	}

	stop(): void {
		this.#clearRetry();
		if (this.#source !== null) {
			this.#source.onopen = this.#source.onmessage = this.#source.onerror = null;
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
