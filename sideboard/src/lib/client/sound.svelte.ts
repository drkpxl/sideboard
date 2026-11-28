/**
 * Sound: the one AudioContext of the app, the emergency alarm (D8) and the Act now chime (D9).
 * No audio files: both sounds are oscillators and gain envelopes. Client only: nothing here
 * touches `window` until a method is called, so importing it on the server is safe.
 *
 * API (`import { sound } from '#lib/client/sound.svelte.ts'`):
 *
 *   sound.state            'idle' | 'running' | 'blocked'   read-only, reactive.
 *                          idle: no context yet (or none exists in this browser).
 *                          running: the context exists and is running.
 *                          blocked: the context exists and is suspended after resume()
 *                          (the browser wants a tap before it lets the page make sound).
 *   sound.test()           Promise<'running' | 'blocked'>   creates or resumes the context and
 *                          reports the result. Plays nothing. Resolves 'blocked' when the
 *                          browser has no AudioContext or does not settle within 1 second.
 *   sound.update(emergencyIds, actNowIds)
 *                          the one input, called by Board from a single effect with the ids of
 *                          `vm.tiers.emergency` and `vm.tiers.actNow`. Idempotent.
 *   sound.silence()        what a tap does: silences the alarm for the emergencies showing now.
 *   sound.destroy()        stops the alarm, removes both tap listeners, closes the context.
 *   sound.storageOk        boolean   whether localStorage works (write, read back, remove), tested once.
 *
 * Alarm: starts when an emergency id appears that has not been silenced and repeats every 2
 * seconds (a six beep, two tone pattern, about 1.3 s) until the list empties or a tap silences it.
 * It is scheduled ahead on the audio clock (two repetitions ahead) from one setInterval of 2 s,
 * the only timer in this module. One `pointerdown` listener on `window` exists only while an
 * emergency is showing. A tap silences the ids showing now and leaves the red. A new id
 * re-arms the alarm. When the list empties the alarm stops and the silenced set is cleared.
 * The tap never starts audio: it only silences. A second listener, `pointerup` on `window` for the
 * life of the page (from the first update until destroy), only resumes a suspended context, for a
 * WebView that wants a tap before it allows audio. A context the platform closed is recreated.
 *
 * Chime: one two-note chime when `actNowIds` holds an id that was not in the last list, one chime
 * however many arrive together. Silent while an emergency is showing (the ids are still recorded,
 * so they do not chime when the emergency clears). Dropped quietly if the context is blocked.
 *
 * Reloads: the chimed Act now ids (`chimedActNowIds`) and the silenced emergency ids
 * (`silencedEmergencyIds`) live in localStorage, each cleared when its list empties, so a
 * reload neither chimes again nor restarts a silenced alarm. An unsilenced emergency sounds again.
 * Where storage does not work, the first update after a page load records the Act now ids it sees
 * as already chimed and plays no chime for them: a nightly reload must not chime for what stands.
 *
 * Failures are quiet: no AudioContext, a suspended context, or blocked storage never throw and
 * never log.
 */

export type SoundState = 'idle' | 'running' | 'blocked';

const CHIMED_KEY = 'chimedActNowIds';
const SILENCED_KEY = 'silencedEmergencyIds';
/** Seconds between alarm repetitions, and the interval that schedules them. */
const ALARM_PERIOD = 2;
/** Beeps in one repetition: [frequency Hz, offset s]. Each lasts BEEP seconds. */
const ALARM_BEEPS: readonly (readonly [number, number])[] = [
	[880, 0],
	[660, 0.22],
	[880, 0.44],
	[660, 0.66],
	[880, 0.88],
	[660, 1.1]
];
const BEEP = 0.18;
/** The 1.x chime: a soft major third. */
const CHIME_NOTES: readonly (readonly [number, number])[] = [
	[523.25, 0],
	[659.25, 0.28]
];

/** True when localStorage works: write, read back, remove. False when it is off or throws. */
function storageWorks(): boolean {
	try {
		const key = '__sideboardStorageTest';
		localStorage.setItem(key, '1');
		const ok = localStorage.getItem(key) === '1';
		localStorage.removeItem(key);
		return ok;
	} catch {
		return false;
	}
}

function readIds(key: string): string[] {
	try {
		const v: unknown = JSON.parse(localStorage.getItem(key) ?? '[]');
		return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
	} catch {
		return [];
	}
}

function writeIds(key: string, ids: Iterable<string>): void {
	try {
		const list = [...ids];
		if (list.length > 0) localStorage.setItem(key, JSON.stringify(list));
		else localStorage.removeItem(key);
	} catch {
		/* storage blocked: the sound still works, a reload may repeat it */
	}
}

class Sound {
	state = $state<SoundState>('idle');

	#ctx: AudioContext | null = null;
	#loaded = false;
	/** True once the first update of this page load has run. Survives destroy(). */
	#seen = false;
	#storageOk: boolean | null = null;
	#chimed = new Set<string>();
	#silenced = new Set<string>();
	#emergency: string[] = [];
	#timer: ReturnType<typeof setInterval> | null = null;
	#listening = false;
	#master: GainNode | null = null;
	#nextAt = 0;
	#playing = new Set<OscillatorNode>();

	/** Whether localStorage works here. Tested once, on first ask. Plain value, never reactive. */
	get storageOk(): boolean {
		if (this.#storageOk === null) {
			// On the server there is no storage to test and nothing to remember.
			if (typeof window === 'undefined') return false;
			this.#storageOk = storageWorks();
		}
		return this.#storageOk;
	}

	/** Forget a context the platform has closed, with everything that hung off it. */
	#drop(): void {
		const ctx = this.#ctx;
		this.#ctx = null;
		if (ctx !== null) ctx.onstatechange = null;
		this.#playing.clear();
		this.#master = null;
		this.#nextAt = 0;
		this.state = 'idle';
	}

	/** Create the context on first need, or again after the platform closed it. Null when the browser has none. */
	#open(): AudioContext | null {
		if (this.#ctx !== null) {
			if (this.#ctx.state !== 'closed') return this.#ctx;
			this.#drop();
		}
		try {
			const Ctor: typeof AudioContext | undefined =
				window.AudioContext ??
				(window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
			if (!Ctor) return null;
			const ctx = new Ctor();
			ctx.onstatechange = () => this.#sync();
			this.#ctx = ctx;
			return ctx;
		} catch {
			return null;
		}
	}

	#sync(): void {
		const ctx = this.#ctx;
		this.state = ctx === null ? 'idle' : ctx.state === 'running' ? 'running' : 'blocked';
	}

	/** Create or resume the context. A browser that refuses may leave resume() pending, so wait at most 1 s. */
	async #resume(): Promise<'running' | 'blocked'> {
		const ctx = this.#open();
		if (ctx === null) return 'blocked';
		if (ctx.state !== 'running') {
			let timer: ReturnType<typeof setTimeout> | undefined;
			try {
				await Promise.race([
					ctx.resume(),
					new Promise<void>((done) => {
						timer = setTimeout(done, 1000);
					})
				]);
			} catch {
				/* refused: stay quiet */
			}
			if (timer !== undefined) clearTimeout(timer);
		}
		if (this.#ctx === ctx) this.#sync();
		return ctx.state === 'running' ? 'running' : 'blocked';
	}

	test(): Promise<'running' | 'blocked'> {
		return this.#resume();
	}

	update(emergencyIds: readonly string[], actNowIds: readonly string[]): void {
		this.#watchTaps();
		if (!this.#loaded) {
			this.#loaded = true;
			// Without storage the sets in memory are all there is: keep them across destroy().
			if (this.storageOk) {
				this.#chimed = new Set(readIds(CHIMED_KEY));
				this.#silenced = new Set(readIds(SILENCED_KEY));
			}
		}
		if (!this.#seen) {
			this.#seen = true;
			// A reload lost the chimed ids (no storage): what is standing now was chimed before it.
			if (!this.storageOk) this.#chimed = new Set(actNowIds);
		}
		this.#emergency = [...emergencyIds];
		this.#applyEmergency();
		this.#applyActNow(actNowIds);
	}

	silence(): void {
		this.#silenced = new Set(this.#emergency);
		writeIds(SILENCED_KEY, this.#silenced);
		this.#stopAlarm();
	}

	destroy(): void {
		this.#stopAlarm();
		this.#unlisten();
		this.#unwatchTaps();
		const ctx = this.#ctx;
		this.#ctx = null;
		this.#loaded = false;
		this.#emergency = [];
		this.state = 'idle';
		if (ctx !== null) {
			ctx.onstatechange = null;
			try {
				void ctx.close().catch(() => {});
			} catch {
				/* already closed */
			}
		}
	}

	// ------------------------------------------------------------ emergency

	#onTap = (): void => {
		this.silence();
	};

	#listen(): void {
		if (this.#listening) return;
		this.#listening = true;
		window.addEventListener('pointerdown', this.#onTap, { passive: true });
	}

	#unlisten(): void {
		if (!this.#listening) return;
		this.#listening = false;
		window.removeEventListener('pointerdown', this.#onTap);
	}

	// One pointerup listener for the life of the page (from the first update, until destroy). It
	// only wakes a suspended context: a WebView that wants a tap before audio gets its tap. It
	// plays nothing and starts no alarm. The silence tap above is pointerdown, so it runs first.
	#watching = false;

	#onUp = (): void => {
		const ctx = this.#ctx;
		if (ctx === null || ctx.state !== 'suspended') return;
		try {
			void ctx.resume().catch(() => {});
		} catch {
			/* refused: stay quiet */
		}
	};

	#watchTaps(): void {
		if (this.#watching) return;
		this.#watching = true;
		window.addEventListener('pointerup', this.#onUp, { passive: true });
	}

	#unwatchTaps(): void {
		if (!this.#watching) return;
		this.#watching = false;
		window.removeEventListener('pointerup', this.#onUp);
	}

	#applyEmergency(): void {
		const ids = this.#emergency;
		if (ids.length === 0) {
			this.#stopAlarm();
			this.#unlisten();
			if (this.#silenced.size > 0) {
				this.#silenced = new Set();
				writeIds(SILENCED_KEY, this.#silenced);
			}
			return;
		}
		this.#listen();
		// Forget silenced ids that are gone, so one that returns sounds again.
		const kept = ids.filter((id) => this.#silenced.has(id));
		if (kept.length !== this.#silenced.size) {
			this.#silenced = new Set(kept);
			writeIds(SILENCED_KEY, this.#silenced);
		}
		if (ids.some((id) => !this.#silenced.has(id))) this.#startAlarm();
		else this.#stopAlarm();
	}

	#startAlarm(): void {
		if (this.#timer !== null) return;
		void this.#resume().then(() => {
			if (this.#timer !== null) this.#schedule();
		});
		this.#timer = setInterval(() => {
			const ctx = this.#ctx;
			if (ctx !== null && ctx.state !== 'running') void this.#resume();
			this.#schedule();
		}, ALARM_PERIOD * 1000);
	}

	#stopAlarm(): void {
		if (this.#timer !== null) {
			clearInterval(this.#timer);
			this.#timer = null;
		}
		for (const osc of this.#playing) {
			try {
				osc.stop();
			} catch {
				/* already stopped */
			}
		}
		this.#playing.clear();
		if (this.#master !== null) {
			try {
				this.#master.disconnect();
			} catch {
				/* already disconnected */
			}
			this.#master = null;
		}
		this.#nextAt = 0;
	}

	/** Put every repetition that starts within the next 4 s on the audio clock. */
	#schedule(): void {
		const ctx = this.#ctx;
		if (ctx === null || ctx.state !== 'running') return;
		try {
			if (this.#master === null) {
				const master = ctx.createGain();
				master.gain.value = 0.3;
				master.connect(ctx.destination);
				this.#master = master;
			}
			const now = ctx.currentTime;
			if (this.#nextAt < now) this.#nextAt = now + 0.05;
			while (this.#nextAt < now + 2 * ALARM_PERIOD) {
				this.#pattern(ctx, this.#master, this.#nextAt);
				this.#nextAt += ALARM_PERIOD;
			}
		} catch {
			/* audio failed: stay quiet */
		}
	}

	#pattern(ctx: AudioContext, out: GainNode, at: number): void {
		for (const [freq, offset] of ALARM_BEEPS) {
			const start = at + offset;
			const osc = ctx.createOscillator();
			const gain = ctx.createGain();
			osc.type = 'square';
			osc.frequency.value = freq;
			gain.gain.setValueAtTime(0, start);
			gain.gain.linearRampToValueAtTime(1, start + 0.01);
			gain.gain.setValueAtTime(1, start + BEEP - 0.02);
			gain.gain.linearRampToValueAtTime(0, start + BEEP);
			osc.connect(gain);
			gain.connect(out);
			osc.onended = () => {
				this.#playing.delete(osc);
				try {
					gain.disconnect();
				} catch {
					/* already disconnected */
				}
			};
			this.#playing.add(osc);
			osc.start(start);
			osc.stop(start + BEEP + 0.02);
		}
	}

	// ------------------------------------------------------------- act now

	#applyActNow(ids: readonly string[]): void {
		if (ids.length === 0) {
			if (this.#chimed.size > 0) {
				this.#chimed = new Set();
				writeIds(CHIMED_KEY, this.#chimed);
			}
			return;
		}
		const fresh = ids.some((id) => !this.#chimed.has(id));
		const changed = fresh || ids.length !== this.#chimed.size;
		this.#chimed = new Set(ids);
		if (changed) writeIds(CHIMED_KEY, this.#chimed);
		if (fresh && this.#emergency.length === 0) void this.#chime();
	}

	async #chime(): Promise<void> {
		if ((await this.#resume()) !== 'running') return;
		const ctx = this.#ctx;
		// An emergency may have started while the context was waking up.
		if (ctx === null || this.#emergency.length > 0) return;
		try {
			const master = ctx.createGain();
			master.gain.value = 0.22;
			master.connect(ctx.destination);
			const t0 = ctx.currentTime;
			CHIME_NOTES.forEach(([freq, at], i) => {
				const osc = ctx.createOscillator();
				const gain = ctx.createGain();
				osc.type = 'sine';
				osc.frequency.value = freq;
				gain.gain.setValueAtTime(0, t0 + at);
				gain.gain.linearRampToValueAtTime(1, t0 + at + 0.03);
				gain.gain.exponentialRampToValueAtTime(0.001, t0 + at + 1.1);
				osc.connect(gain);
				gain.connect(master);
				if (i === CHIME_NOTES.length - 1) {
					osc.onended = () => {
						try {
							master.disconnect();
						} catch {
							/* already disconnected */
						}
					};
				}
				osc.start(t0 + at);
				osc.stop(t0 + at + 1.2);
			});
		} catch {
			/* audio failed: stay quiet */
		}
	}
}

export const sound = new Sound();
