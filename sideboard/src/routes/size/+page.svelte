<script lang="ts">
	/**
	 * /size: the ambient screen full-screen at one scale, with the value in a corner.
	 * Tap the right half to step up by 0.1, the left half to step down. Nothing is stored and
	 * nothing goes to the server: a reload returns to the start value. The step is kept in
	 * integer tenths so it never shows 0.7000000001.
	 */
	import { untrack } from 'svelte';
	import type { Viewmodel } from '#lib/types.ts';
	import { getBoard } from '#lib/client/board.svelte.ts';
	import Board from '#lib/components/Board.svelte';

	let {
		data
	}: {
		data: {
			vm: Viewmodel;
			scale: number | null;
			words: { hint: string; larger: string; smaller: string };
		};
	} = $props();
	const board = getBoard();

	const MIN = 6;
	const MAX = 14;
	let tenths = $state(untrack(() => Math.trunc((data.scale ?? data.vm.layout.uiScale) * 10 + 0.5)));
	const shown = $derived(`${Math.trunc(tenths / 10)}.${tenths % 10}`);

	// The value badge and the hint are fixed overlays above the board, so they are not painted while
	// an emergency covers the page. The two tap buttons stay: a tap must still reach the window
	// listener that silences the alarm.

	// The real board with only the scale replaced, and Act now emptied so the temperature
	// hero is always the thing being sized. Emergencies are left alone and still cover the page.
	const sized = $derived<Viewmodel>({
		...board.vm,
		layout: {
			...board.vm.layout,
			uiScale: tenths / 10,
			actNow: { lines: [], more: null, classes: 'rows-0', rows: 0, longest: 0 }
		}
	});

	function step(by: number): void {
		// A tap during an emergency silences the sound; it must not also change the scale.
		if (board.vm.tiers.emergency.length > 0) return;
		tenths = Math.min(MAX, Math.max(MIN, tenths + by));
	}
</script>

<Board vm={sized} forced="ambient" />

<button type="button" class="tap left" aria-label={data.words.smaller} onclick={() => step(-1)}></button>
<button type="button" class="tap right" aria-label={data.words.larger} onclick={() => step(1)}></button>
{#if board.vm.tiers.emergency.length === 0}
	<div class="value">{shown}</div>
	<div class="hint">{data.words.hint}</div>
{/if}

<style>
	.tap {
		position: fixed;
		top: 0;
		bottom: 0;
		width: 50%;
		z-index: 2;
		border: 0;
		padding: 0;
		margin: 0;
		background: transparent;
		outline: none;
		-webkit-tap-highlight-color: transparent;
		touch-action: manipulation;
	}
	.left {
		left: 0;
	}
	.right {
		right: 0;
	}
	.value,
	.hint {
		position: fixed;
		z-index: 3;
		pointer-events: none;
		background: rgba(21, 13, 8, 0.92);
		color: #f1e7d3;
		border: 2px solid #d0b070;
	}
	/* The value sits in the bottom right corner, over the empty end of the long drawer, and the hint
	   in the middle of the top rail, so the hero, the doors and the next line stay clear. */
	.value {
		right: 16px;
		bottom: 16px;
		padding: 2px 22px 8px;
		border-radius: 6px;
		font-family: 'Besley', serif;
		font-size: 76px;
		line-height: 1;
	}
	.hint {
		left: 50%;
		top: 6px;
		transform: translateX(-50%);
		padding: 4px 12px;
		border-radius: 6px;
		font-family: 'Archivo', sans-serif;
		font-size: 15px;
		font-weight: 600;
		line-height: 1.25;
		text-align: center;
		width: 360px;
	}
</style>
