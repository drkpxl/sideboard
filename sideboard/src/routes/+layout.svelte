<script lang="ts">
	/**
	 * Root layout: the one place the app's client jobs start.
	 * - the viewmodel store and the single event stream (not on pages whose data says `noStream`)
	 * - the 15 second clock tick, the stage scaling and its listeners
	 * - the 04:10 nightly reload
	 * Everything is stopped when the layout is destroyed.
	 */
	import '#lib/components/board.css';
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import type { Viewmodel } from '#lib/types.ts';
	import { createBoard, setBoard } from '#lib/client/board.svelte.ts';
	import { clock } from '#lib/client/clock.svelte.ts';
	import { stage } from '#lib/client/stage.svelte.ts';

	let { children } = $props();

	// The merged page data: the root layout load's `vm` for every page.
	const board = setBoard(createBoard(() => (page.data as { vm: Viewmodel }).vm));

	// Refit on every tick: some kiosk WebViews never fire resize.
	$effect(() => {
		clock.tick;
		stage.update();
	});

	onMount(() => {
		const stops = [clock.start(), stage.start()];
		if (!(page.data as { noStream?: boolean }).noStream) stops.push(board.start());

		// Reload nightly at 04:10 device time, for kiosk hygiene.
		const now = new Date();
		const at = new Date(now);
		at.setHours(4, 10, 0, 0);
		if (at <= now) at.setDate(at.getDate() + 1);
		const reload = setTimeout(() => location.reload(), at.getTime() - now.getTime());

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
