<script lang="ts">
	/**
	 * /probe: a diagnostic page for the wall tablet's kiosk WebView (D10). A tool, not a board
	 * screen: read it from a screenshot. The server paints every label and a placeholder word for
	 * each value only the browser knows. After mount the browser fills them in, and refreshes
	 * them on the app's existing 15 second clock tick (no timer of its own).
	 * The page plays no sound: `sound.test()` only creates or resumes the audio context.
	 */
	import { onMount } from 'svelte';
	import { getBoard } from '#lib/client/board.svelte.ts';
	import { clock } from '#lib/client/clock.svelte.ts';
	import { sound } from '#lib/client/sound.svelte.ts';

	interface Words {
		title: string;
			version: string;
		android: string;
		ua: string;
		viewport: string;
		visualViewport: string;
		screen: string;
		dpr: string;
		secure: string;
		audio: string;
		audioAfterTap: string;
		wakeLock: string;
		storage: string;
		stream: string;
		lastFrame: string;
		domNodes: string;
		heap: string;
		server: string;
		generatedAt: string;
		haOk: string;
		tz: string;
		locale: string;
		screenChosen: string;
		uiScale: string;
		yes: string;
		no: string;
		needsTap: string;
		notYet: string;
		notConnected: string;
		notReported: string;
		checking: string;
		unknown: string;
		min: string;
		sec: string;
		mb: string;
	}
	interface ServerSide {
		generatedAt: string;
		haOk: boolean;
		tz: string;
		locale: string;
		screen: string;
		uiScale: string;
	}

	let { data }: { data: { words: Words; server: ServerSide } } = $props();
	const board = getBoard();

	// Placeholders first, so the server paint and the hydration paint agree.
	const w = $derived(data.words);
	let ua = $state<string | null>(null);
	let version = $state<string | null>(null);
	let android = $state<string | null>(null);
	let viewport = $state<string | null>(null);
	let visual = $state<string | null>(null);
	let screenSize = $state<string | null>(null);
	let dpr = $state<string | null>(null);
	let secure = $state<boolean | null>(null);
	let wakeLock = $state<boolean | null>(null);
	let storage = $state<boolean | null>(null);
	let domNodes = $state<number | null>(null);
	/** null: not measured yet. -1: the browser does not report it. */
	let heapMb = $state<string | null>(null);
	let stream = $state<string | null>(null);
	let lastFrame = $state<string | null>(null);
	let audio = $state<'running' | 'blocked' | null>(null);
	let audioAfterTap = $state<'running' | 'blocked' | null>(null);

	const two = (n: number): string => String(n).padStart(2, '0');

	function measure(): void {
		const nav = navigator;
		ua = nav.userAgent;
		const chrome = /Chrome\/([\d.]+)/.exec(ua);
		version = chrome ? chrome[1] : null;
		const droid = /Android ([\d.]+)/.exec(ua);
		android = droid ? droid[1] : null;
		viewport = `${window.innerWidth} x ${window.innerHeight}`;
		const vv = window.visualViewport;
		visual = vv ? `${Math.round(vv.width)} x ${Math.round(vv.height)}` : null;
		screenSize = `${screen.width} x ${screen.height}`;
		dpr = String(Math.round(window.devicePixelRatio * 100) / 100);
		secure = window.isSecureContext;
		wakeLock = 'wakeLock' in nav;
		storage = sound.storageOk;
		domNodes = document.querySelectorAll('*').length;
		const mem = (performance as unknown as { memory?: { usedJSHeapSize?: number } }).memory;
		heapMb =
			mem && typeof mem.usedJSHeapSize === 'number' && mem.usedJSHeapSize > 0
				? (mem.usedJSHeapSize / 1048576).toFixed(1)
				: '-1';

		const now = clock.nowMs ?? Date.now();
		const opened = board.streamOpenedAt;
		if (opened === null) {
			stream = '';
		} else {
			const secs = Math.max(0, Math.floor((now - opened) / 1000));
			stream = `${Math.floor(secs / 60)} ${w.min} ${secs % 60} ${w.sec}`;
		}
		const last = board.lastDataAt;
		if (last === null) {
			lastFrame = null;
		} else {
			const d = new Date(last);
			lastFrame = `${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`;
		}
	}

	// Runs once on mount, then on every 15 second clock tick and when the stream opens, closes
	// or delivers a frame. The page has no timer of its own.
	$effect(() => {
		clock.tick;
		clock.nowMs;
		board.streamOpenedAt;
		board.lastDataAt;
		measure();
	});

	onMount(() => {
		let alive = true;
		void sound.test().then((r) => {
			if (alive) audio = r;
		});
		// A tap anywhere runs the audio test again. pointerup, not pointerdown: a touch only
		// counts as a user gesture for audio when the finger lifts.
		const onTap = (): void => {
			void sound.test().then((r) => {
				if (alive) audioAfterTap = r;
			});
		};
		window.addEventListener('pointerup', onTap, { passive: true });
		return () => {
			alive = false;
			window.removeEventListener('pointerup', onTap);
			// Closes the audio context this page opened. The board reopens it on demand.
			sound.destroy();
		};
	});

	const yn = (b: boolean | null): string => (b === null ? w.checking : b ? w.yes : w.no);
	const audioText = (r: 'running' | 'blocked' | null, empty: string): string =>
		r === null ? empty : r === 'running' ? w.yes : w.needsTap;
</script>

<main class="probe">
	<h1>{w.title}</h1>

	<section class="key">
		<div class="row">
			<div class="label">{w.version}</div>
			<div class="big" data-probe="version">{version ?? (ua === null ? w.checking : w.unknown)}</div>
			<div class="small" data-probe="android">
				{w.android}: {ua === null ? w.checking : (android ?? w.notReported)}
			</div>
		</div>
		<div class="row">
			<div class="label">{w.viewport} / {w.dpr}</div>
			<div class="pair">
				<span class="big" data-probe="viewport">{viewport ?? w.checking}</span>
				<span class="big" data-probe="dpr">{dpr ?? w.checking}</span>
			</div>
		</div>
		<div class="row">
			<div class="label">{w.audio}</div>
			<div class="big" data-probe="audio">{audioText(audio, w.checking)}</div>
		</div>
		<div class="row">
			<div class="label">{w.audioAfterTap}</div>
			<div class="big" data-probe="audioAfterTap">{audioText(audioAfterTap, w.notYet)}</div>
		</div>
	</section>

	<section class="more">
		<dl>
			<dt>{w.visualViewport}</dt>
			<dd data-probe="visualViewport">{visual ?? (viewport === null ? w.checking : w.notReported)}</dd>
			<dt>{w.screen}</dt>
			<dd data-probe="screen">{screenSize ?? w.checking}</dd>
			<dt>{w.secure}</dt>
			<dd data-probe="secure">{yn(secure)}</dd>
			<dt>{w.wakeLock}</dt>
			<dd data-probe="wakeLock">{yn(wakeLock)}</dd>
			<dt>{w.storage}</dt>
			<dd data-probe="storage">{yn(storage)}</dd>
			<dt>{w.stream}</dt>
			<dd data-probe="stream">
				{stream === null ? w.checking : stream === '' ? w.notConnected : stream}
			</dd>
			<dt>{w.lastFrame}</dt>
			<dd data-probe="lastFrame">{lastFrame ?? w.checking}</dd>
			<dt>{w.domNodes}</dt>
			<dd data-probe="domNodes">{domNodes ?? w.checking}</dd>
			<dt>{w.heap}</dt>
			<dd data-probe="heap">
				{heapMb === null ? w.checking : heapMb === '-1' ? w.notReported : `${heapMb} ${w.mb}`}
			</dd>
		</dl>
	</section>

	<section class="server">
		<h2>{w.server}</h2>
		<dl>
			<dt>{w.generatedAt}</dt>
			<dd class="wide" data-probe="generatedAt">{data.server.generatedAt}</dd>
			<dt>{w.haOk}</dt>
			<dd data-probe="haOk">{data.server.haOk ? w.yes : w.no}</dd>
			<dt>{w.tz}</dt>
			<dd data-probe="tz">{data.server.tz}</dd>
			<dt>{w.locale}</dt>
			<dd data-probe="locale">{data.server.locale}</dd>
			<dt>{w.screenChosen}</dt>
			<dd data-probe="serverScreen">{data.server.screen}</dd>
			<dt>{w.uiScale}</dt>
			<dd data-probe="uiScale">{data.server.uiScale}</dd>
		</dl>
	</section>

	<section class="ua">
		<div class="label">{w.ua}</div>
		<div class="uastring" data-probe="ua">{ua ?? w.checking}</div>
	</section>
</main>

<style>
	.probe {
		position: fixed;
		inset: 0;
		overflow: hidden;
		box-sizing: border-box;
		padding: 14px 32px;
		/* The tool page takes its colours from the Credenza ground, not from the board stylesheet. */
		--ground: #2e1e14;
		--card: #3a2619;
		--ink: #f1e7d3;
		--ink-mid: #cbbea5;
		--radius: 4px;
		background: var(--ground);
		color: var(--ink);
		font-family: 'Archivo', sans-serif;
		display: grid;
		grid-template-columns: 6fr 5fr;
		grid-template-rows: auto auto auto auto;
		column-gap: 36px;
		row-gap: 8px;
		align-content: start;
	}
	h1 {
		grid-column: 1 / 3;
		font-family: 'Besley', serif;
		font-weight: 500;
		font-size: 28px;
		line-height: 1.1;
		color: var(--ink-mid);
	}
	h2 {
		font-family: 'Besley', serif;
		font-weight: 500;
		font-size: 24px;
		line-height: 1.1;
		color: var(--ink-mid);
		margin-bottom: 4px;
	}
	.label {
		font-size: 22px;
		line-height: 1.1;
		color: var(--ink-mid);
	}
	.key {
		grid-column: 1;
		grid-row: 2 / 4;
		display: flex;
		flex-direction: column;
		gap: 8px;
	}
	.row {
		background: var(--card);
		border-radius: var(--radius);
		padding: 8px 18px 10px;
	}
	.big {
		font-family: 'Besley', serif;
		font-weight: 600;
		font-size: 48px;
		line-height: 1.1;
		overflow-wrap: anywhere;
	}
	.small {
		font-size: 26px;
		line-height: 1.15;
	}
	.pair {
		display: flex;
		gap: 40px;
		align-items: baseline;
	}
	.more {
		grid-column: 2;
		grid-row: 2;
	}
	.server {
		grid-column: 2;
		grid-row: 3;
	}
	dl {
		display: grid;
		grid-template-columns: max-content 1fr;
		column-gap: 20px;
		row-gap: 2px;
		align-items: baseline;
	}
	dt {
		font-size: 24px;
		line-height: 1.2;
		color: var(--ink-mid);
	}
	dd {
		font-family: 'Besley', serif;
		font-weight: 600;
		font-size: 28px;
		line-height: 1.2;
		overflow-wrap: anywhere;
	}
	.server dd {
		font-size: 24px;
	}
	/* A long value takes the whole row, under its label. */
	.server dd.wide {
		grid-column: 1 / -1;
		overflow-wrap: normal;
		margin-bottom: 2px;
	}
	.ua {
		grid-column: 1 / 3;
		grid-row: 4;
	}
	.uastring {
		font-size: 24px;
		line-height: 1.15;
		overflow-wrap: anywhere;
		word-break: break-all;
	}
</style>
