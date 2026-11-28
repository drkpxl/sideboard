<script lang="ts">
	/**
	 * Root layout: the one place the app's client jobs start.
	 * - the viewmodel store and the single event stream
	 * - the 15 second clock tick, the stage scaling and its listeners
	 * - on that tick, a new stream when none has delivered a frame for 90 seconds
	 * - the 04:10 nightly reload, only while the stream is open (retried every 5 minutes)
	 * Everything is stopped when the layout is destroyed.
	 */
	import '#lib/components/board.css';
	import { onMount, untrack } from 'svelte';
	import { page } from '$app/state';
	import type { Viewmodel } from '#lib/types.ts';
	import { createBoard, setBoard } from '#lib/client/board.svelte.ts';
	import { clock } from '#lib/client/clock.svelte.ts';
	import { stage } from '#lib/client/stage.svelte.ts';

	let { children } = $props();

	// The merged page data: the root layout load's `vm` for every page.
	const board = setBoard(createBoard(() => (page.data as { vm: Viewmodel }).vm));

	// Refit on every tick: some kiosk WebViews never fire resize.
	// On the same tick, a silent stream (no frame for 90 seconds) is replaced.
	$effect(() => {
		clock.tick;
		stage.update();
		untrack(() => {
			if (clock.monoMs !== null) board.check(clock.monoMs);
		});
	});

	onMount(() => {
		const stops = [clock.start(), stage.start(), board.start()];

		// Reload nightly at 04:10 device time, for kiosk hygiene. A reload while the server is down
		// would leave the kiosk on the browser's error page, so reload only while the stream is
		// open, and otherwise try again every 5 minutes. One timeout at a time.
		let reload: ReturnType<typeof setTimeout>;
		const attempt = () => {
			if (board.streamOpenedAt !== null) location.reload();
			else reload = setTimeout(attempt, 5 * 60_000);
		};
		const now = new Date();
		const at = new Date(now);
		at.setHours(4, 10, 0, 0);
		if (at <= now) at.setDate(at.getDate() + 1);
		reload = setTimeout(attempt, at.getTime() - now.getTime());

		return () => {
			clearTimeout(reload);
			for (const stop of stops) stop();
		};
	});
</script>

<svelte:head>
	<title>Sideboard</title>
	<link rel="icon" href="data:," />
</svelte:head>

{@render children()}
