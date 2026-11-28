import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The sound state machine, with a stubbed AudioContext, window and localStorage and fake timers.
 * Every test loads a fresh module instance (`vi.resetModules`), which is what a page reload is.
 */

interface FakeOsc {
	type: string;
	frequency: { value: number };
	startAt: number | null;
	stopped: boolean;
	onended: (() => void) | null;
	connect(): void;
	disconnect(): void;
	start(at: number): void;
	stop(): void;
}

class FakeCtx {
	static all: FakeCtx[] = [];
	/** When false, resume() stays pending and the context stays suspended (a WebView wanting a tap). */
	static allowed = true;
	static created = 0;
	state: 'running' | 'suspended' | 'closed' = 'running';
	onstatechange: (() => void) | null = null;
	destination = {};
	oscs: FakeOsc[] = [];
	resumes = 0;
	#t0 = Date.now();
	constructor() {
		FakeCtx.created++;
		FakeCtx.all.push(this);
		if (!FakeCtx.allowed) this.state = 'suspended';
	}
	get currentTime(): number {
		return (Date.now() - this.#t0) / 1000;
	}
	#set(state: 'running' | 'suspended' | 'closed'): void {
		this.state = state;
		this.onstatechange?.();
	}
	resume(): Promise<void> {
		this.resumes++;
		if (this.state === 'closed') return Promise.reject(new Error('closed'));
		if (!FakeCtx.allowed) return new Promise(() => {});
		this.#set('running');
		return Promise.resolve();
	}
	/** What the platform does on its own. */
	platformClose(): void {
		this.#set('closed');
	}
	close(): Promise<void> {
		this.state = 'closed';
		return Promise.resolve();
	}
	createGain() {
		return {
			gain: {
				value: 0,
				setValueAtTime() {},
				linearRampToValueAtTime() {},
				exponentialRampToValueAtTime() {}
			},
			connect() {},
			disconnect() {}
		};
	}
	createOscillator(): FakeOsc {
		const osc: FakeOsc = {
			type: 'sine',
			frequency: { value: 0 },
			startAt: null,
			stopped: false,
			onended: null,
			connect() {},
			disconnect() {},
			start: (at: number) => {
				osc.startAt = at;
				this.oscs.push(osc);
			},
			stop: () => {
				osc.stopped = true;
			}
		};
		return osc;
	}
}

type Listener = () => void;
let listeners: Map<string, Set<Listener>>;
let store: Map<string, string>;
let storageBroken: boolean;

function installGlobals(): void {
	listeners = new Map();
	FakeCtx.all = [];
	FakeCtx.allowed = true;
	FakeCtx.created = 0;
	const g = globalThis as Record<string, unknown>;
	g.window = {
		AudioContext: FakeCtx,
		addEventListener(type: string, fn: Listener) {
			if (!listeners.has(type)) listeners.set(type, new Set());
			listeners.get(type)!.add(fn);
		},
		removeEventListener(type: string, fn: Listener) {
			listeners.get(type)?.delete(fn);
		}
	};
	g.localStorage = {
		getItem(k: string) {
			if (storageBroken) throw new Error('storage off');
			return store.get(k) ?? null;
		},
		setItem(k: string, v: string) {
			if (storageBroken) throw new Error('storage off');
			store.set(k, String(v));
		},
		removeItem(k: string) {
			if (storageBroken) throw new Error('storage off');
			store.delete(k);
		}
	};
}

const tap = (type: 'pointerdown' | 'pointerup'): void => {
	for (const fn of [...(listeners.get(type) ?? [])]) fn();
};
const count = (type: string): number => listeners.get(type)?.size ?? 0;

/** Square waves started: the alarm. */
const beeps = (): number =>
	FakeCtx.all.reduce((n, c) => n + c.oscs.filter((o) => o.type === 'square').length, 0);
/** First notes of the chime. */
const chimes = (): number =>
	FakeCtx.all.reduce(
		(n, c) => n + c.oscs.filter((o) => o.type === 'sine' && o.frequency.value === 523.25).length,
		0
	);
const run = async (ms: number): Promise<void> => {
	await vi.advanceTimersByTimeAsync(ms);
};

type SoundModule = typeof import('./sound.svelte.ts');
async function load(): Promise<SoundModule['sound']> {
	vi.resetModules();
	return (await import('./sound.svelte.ts')).sound;
}

beforeEach(() => {
	vi.useFakeTimers();
	store = new Map();
	storageBroken = false;
	installGlobals();
});

afterEach(() => {
	vi.useRealTimers();
	const g = globalThis as Record<string, unknown>;
	delete g.window;
	delete g.localStorage;
});

describe('emergency alarm', () => {
	it('starts for an unsilenced emergency and keeps scheduling', async () => {
		const sound = await load();
		sound.update(['e1'], []);
		await run(100);
		const first = beeps();
		expect(first).toBeGreaterThanOrEqual(6);
		await run(10_000);
		expect(beeps()).toBeGreaterThan(first + 12);
		sound.destroy();
	});

	it('a tap silences it and nothing more is scheduled', async () => {
		const sound = await load();
		sound.update(['e1'], []);
		await run(100);
		tap('pointerdown');
		const at = beeps();
		await run(20_000);
		expect(beeps()).toBe(at);
		expect(vi.getTimerCount()).toBe(0);
		sound.destroy();
	});

	it('a new id re-arms the alarm', async () => {
		const sound = await load();
		sound.update(['e1'], []);
		await run(100);
		tap('pointerdown');
		const at = beeps();
		sound.update(['e1'], []);
		await run(5000);
		expect(beeps()).toBe(at);
		sound.update(['e1', 'e2'], []);
		await run(5000);
		expect(beeps()).toBeGreaterThan(at);
		sound.destroy();
	});

	it('an empty list stops everything and clears the silenced set', async () => {
		const sound = await load();
		sound.update(['e1'], []);
		await run(100);
		tap('pointerdown');
		expect(store.get('silencedEmergencyIds')).toBe('["e1"]');
		sound.update([], []);
		expect(store.has('silencedEmergencyIds')).toBe(false);
		expect(vi.getTimerCount()).toBe(0);
		expect(count('pointerdown')).toBe(0);
		const at = beeps();
		sound.update(['e1'], []);
		await run(3000);
		expect(beeps()).toBeGreaterThan(at);
		sound.destroy();
	});

	it('silenced ids survive a new module instance (a reload)', async () => {
		let sound = await load();
		sound.update(['e1'], []);
		await run(100);
		tap('pointerdown');
		sound.destroy();
		sound = await load();
		const at = beeps();
		sound.update(['e1'], []);
		await run(5000);
		expect(beeps()).toBe(at);
		sound.update(['e1', 'e2'], []);
		await run(3000);
		expect(beeps()).toBeGreaterThan(at);
		sound.destroy();
	});

	it('an unsilenced emergency sounds again after a reload', async () => {
		let sound = await load();
		sound.update(['e1'], []);
		await run(100);
		sound.destroy();
		sound = await load();
		const at = beeps();
		sound.update(['e1'], []);
		await run(3000);
		expect(beeps()).toBeGreaterThan(at);
		sound.destroy();
	});
});

describe('act now chime', () => {
	it('one chime for several new ids', async () => {
		const sound = await load();
		sound.update([], ['a', 'b', 'c']);
		await run(100);
		expect(chimes()).toBe(1);
		sound.destroy();
	});

	it('no chime on the same ids again', async () => {
		const sound = await load();
		sound.update([], ['a', 'b']);
		await run(100);
		sound.update([], ['a', 'b']);
		sound.update([], ['b', 'a']);
		await run(100);
		expect(chimes()).toBe(1);
		sound.update([], ['a', 'b', 'c']);
		await run(100);
		expect(chimes()).toBe(2);
		sound.destroy();
	});

	it('no chime during an emergency, and none for those ids when it clears', async () => {
		const sound = await load();
		sound.update(['e1'], ['a']);
		await run(100);
		expect(chimes()).toBe(0);
		sound.update([], ['a']);
		await run(100);
		expect(chimes()).toBe(0);
		sound.destroy();
	});

	it('ids chimed before a reload do not chime again', async () => {
		let sound = await load();
		sound.update([], ['a']);
		await run(100);
		sound.destroy();
		sound = await load();
		sound.update([], ['a']);
		await run(100);
		expect(chimes()).toBe(1);
		sound.destroy();
	});
});

describe('C5a: a context the platform closed', () => {
	it('is dropped and recreated', async () => {
		const sound = await load();
		sound.update(['e1'], []);
		await run(100);
		expect(FakeCtx.created).toBe(1);
		FakeCtx.all[0].platformClose();
		const before = FakeCtx.all[0].oscs.length;
		await run(6000);
		expect(FakeCtx.created).toBe(2);
		expect(FakeCtx.all[0].oscs.length).toBe(before);
		expect(FakeCtx.all[1].oscs.length).toBeGreaterThanOrEqual(6);
		expect(sound.state).toBe('running');
		sound.destroy();
	});

	it('also for the chime', async () => {
		const sound = await load();
		sound.update([], ['a']);
		await run(100);
		FakeCtx.all[0].platformClose();
		sound.update([], ['a', 'b']);
		await run(100);
		expect(FakeCtx.created).toBe(2);
		expect(chimes()).toBe(2);
		sound.destroy();
	});
});

describe('C5b: a WebView that wants a tap before audio', () => {
	it('one pointerup listener from the first update until destroy', async () => {
		const sound = await load();
		expect(count('pointerup')).toBe(0);
		sound.update([], []);
		sound.update([], []);
		expect(count('pointerup')).toBe(1);
		sound.destroy();
		expect(count('pointerup')).toBe(0);
		expect(count('pointerdown')).toBe(0);
		expect(vi.getTimerCount()).toBe(0);
	});

	it('a tap wakes a suspended context and the alarm then sounds', async () => {
		FakeCtx.allowed = false;
		const sound = await load();
		sound.update(['e1'], []);
		await run(3000);
		expect(FakeCtx.all[0].state).toBe('suspended');
		expect(beeps()).toBe(0);
		FakeCtx.allowed = true;
		tap('pointerup');
		expect(FakeCtx.all[0].state).toBe('running');
		expect(sound.state).toBe('running');
		await run(3000);
		expect(beeps()).toBeGreaterThanOrEqual(6);
		sound.destroy();
	});

	it('the silence tap runs first: the resume that follows does not start the alarm', async () => {
		FakeCtx.allowed = false;
		const sound = await load();
		sound.update(['e1'], []);
		await run(3000);
		FakeCtx.allowed = true;
		tap('pointerdown');
		tap('pointerup');
		expect(FakeCtx.all[0].state).toBe('running');
		await run(10_000);
		expect(beeps()).toBe(0);
		// A new id still sounds.
		sound.update(['e1', 'e2'], []);
		await run(3000);
		expect(beeps()).toBeGreaterThanOrEqual(6);
		sound.destroy();
	});

	it('plays nothing by itself', async () => {
		FakeCtx.allowed = false;
		const sound = await load();
		sound.update([], []);
		tap('pointerup');
		await run(5000);
		expect(FakeCtx.created).toBe(0);
		expect(beeps() + chimes()).toBe(0);
		sound.destroy();
	});
});

describe('C5c: storage that does not work', () => {
	it('reports storageOk', async () => {
		let sound = await load();
		expect(sound.storageOk).toBe(true);
		expect(store.size).toBe(0);
		storageBroken = true;
		sound = await load();
		expect(sound.storageOk).toBe(false);
	});

	it('the first update records standing ids without a chime; later new ids chime', async () => {
		storageBroken = true;
		let sound = await load();
		sound.update([], ['a', 'b']);
		await run(100);
		expect(chimes()).toBe(0);
		sound.update([], ['a', 'b']);
		await run(100);
		expect(chimes()).toBe(0);
		sound.destroy();
		// a reload
		sound = await load();
		sound.update([], ['a', 'b']);
		await run(100);
		expect(chimes()).toBe(0);
		sound.update([], ['a', 'b', 'c']);
		await run(100);
		expect(chimes()).toBe(1);
		sound.destroy();
	});

	it('destroy and update in one page load (leaving /probe) does not chime for what stands', async () => {
		storageBroken = true;
		const sound = await load();
		sound.update([], ['a']);
		await run(100);
		sound.destroy();
		sound.update([], ['a']);
		await run(100);
		expect(chimes()).toBe(0);
		sound.update([], ['a', 'b']);
		await run(100);
		expect(chimes()).toBe(1);
		sound.destroy();
	});

	it('an unsilenced emergency still sounds after a reload', async () => {
		storageBroken = true;
		const sound = await load();
		sound.update(['e1'], ['a']);
		await run(3000);
		expect(beeps()).toBeGreaterThanOrEqual(6);
		expect(chimes()).toBe(0);
		sound.destroy();
	});

	it('with working storage the first update chimes as normal', async () => {
		const sound = await load();
		sound.update([], ['a']);
		await run(100);
		expect(chimes()).toBe(1);
		sound.destroy();
	});
});
