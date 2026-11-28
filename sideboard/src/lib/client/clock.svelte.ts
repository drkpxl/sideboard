/**
 * The one clock for the whole app.
 *
 * One 15 second interval bumps `clock.tick` and refreshes `clock.nowMs`.
 * Components read `clock.tick` (or the text functions below) so they repaint
 * on the tick and not before. The text functions are the only formatting the
 * client does: the clock face and the countdown line, from `vm.tz`,
 * `vm.hour12` and the `inMinTpl` / `inHmTpl` strings.
 *
 * Server render: `nowMs` is null, so the text is built from `vm.generatedAt`.
 * Hydration renders the same thing. `start()` (called on mount) switches to
 * the device clock, so the first client paint and the server paint agree.
 *
 * Module-level state is safe on the server because only `start()` writes it
 * and `start()` never runs there.
 */
import type { Viewmodel } from '#lib/types.ts';

const TICK_MS = 15_000;

class Clock {
	/** Counts 15 second ticks since `start()`. Read it to repaint on the tick. */
	tick = $state(0);
	/** Device time in epoch ms, refreshed every tick. Null until mounted (server render, hydration). */
	nowMs = $state<number | null>(null);
	#timer: ReturnType<typeof setInterval> | null = null;

	/** Start the single interval. Safe to call twice. Returns a stop function. */
	start(): () => void {
		if (this.#timer === null) {
			this.nowMs = Date.now();
			this.#timer = setInterval(() => {
				this.nowMs = Date.now();
				this.tick += 1;
			}, TICK_MS);
		}
		return () => this.stop();
	}

	stop(): void {
		if (this.#timer !== null) {
			clearInterval(this.#timer);
			this.#timer = null;
		}
	}

	/** Current epoch ms: the device clock once mounted, else the viewmodel's `generatedAt`. */
	now(vm: Viewmodel): number {
		if (this.nowMs !== null) return this.nowMs;
		const t = Date.parse(vm.generatedAt);
		return Number.isFinite(t) ? t : 0;
	}
}

export const clock = new Clock();

// Built once per time zone, not on every tick. Digits only: the 1.x clock face
// is "h:mm" with a literal AM or PM, so we read hour and minute as numbers.
let cachedTz = '';
let cachedFmt: Intl.DateTimeFormat | null = null;

function formatter(tz: string): Intl.DateTimeFormat {
	if (cachedFmt === null || cachedTz !== tz) {
		const opts: Intl.DateTimeFormatOptions = { hour: 'numeric', minute: 'numeric', hourCycle: 'h23' };
		try {
			cachedFmt = new Intl.DateTimeFormat('en-US', { ...opts, timeZone: tz });
		} catch {
			cachedFmt = new Intl.DateTimeFormat('en-US', opts);
		}
		cachedTz = tz;
	}
	return cachedFmt;
}

/** The clock face, e.g. "6:52 AM" (`withMeridiem`), "6:52" or "18:52" in 24 hour mode. */
export function clockText(vm: Viewmodel, withMeridiem: boolean): string {
	const parts = formatter(vm.tz).formatToParts(clock.now(vm));
	let h = 0;
	let m = '00';
	for (const p of parts) {
		if (p.type === 'hour') h = Number(p.value) % 24;
		else if (p.type === 'minute') m = p.value.padStart(2, '0');
	}
	if (!vm.hour12) return `${h}:${m}`;
	const hh = h % 12 === 0 ? 12 : h % 12;
	return withMeridiem ? `${hh}:${m} ${h < 12 ? 'AM' : 'PM'}` : `${hh}:${m}`;
}

function fill(tpl: string | undefined, vars: Record<string, number>): string {
	let s = tpl ?? '';
	for (const k of Object.keys(vars)) s = s.replace(`{${k}}`, String(vars[k]));
	return s;
}

/** "in 48 min" or "in 1 h 52 min" from the countdown's `leaveISO`. Empty when there is nothing to count to. */
export function countdownText(vm: Viewmodel): string {
	const iso = vm.morning.countdown.leaveISO;
	if (!iso) return '';
	const mins = Math.round((Date.parse(iso) - clock.now(vm)) / 60000);
	if (!(mins >= 0)) return '';
	return mins >= 90
		? fill(vm.strings.inHmTpl, { h: Math.floor(mins / 60), m: mins % 60 })
		: fill(vm.strings.inMinTpl, { m: mins });
}

/** The `dataOldTpl` text for a stream that has been quiet this many ms. Used by the stale note. */
export function dataOldText(vm: Viewmodel, ageMs: number): string {
	return fill(vm.strings.dataOldTpl, { m: Math.round(ageMs / 60000) });
}
