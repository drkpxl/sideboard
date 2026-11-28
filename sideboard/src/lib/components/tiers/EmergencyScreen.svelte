<script lang="ts">
	/**
	 * Emergency layer (D8). Props: `{ vm: Viewmodel }`. Mounted by Board at the `.board` level,
	 * outside `.stage`, so it covers the whole viewport on any aspect ratio.
	 *
	 * Markup: `.emergency[data-tier="emergency"][role="alert"]` (the red ground, fills the board)
	 * holds `.pulse` (the one animated layer: opacity only) and `.box`, a 1920 by 1200 design pixel
	 * box centred and scaled by `--fit`, with one `.line` per emergency. Text never animates.
	 *
	 * Type: `vm.layout.emergency.classes` ("rows-N", plus "long" or "xlong") picks `--s`, the base
	 * size in design pixels; the line is `--s * --ui-scale`. Every step is monotonic: more rows or a longer
	 * class never gives larger type. The worst case (rows-8 xlong at scale 1.4, every line wrapped to
	 * two) still fits the box.
	 */
	import type { Viewmodel } from '#lib/types.ts';

	let { vm }: { vm: Viewmodel } = $props();
</script>

<div class="emergency {vm.layout.emergency.classes}" data-tier="emergency" role="alert">
	<div class="pulse"></div>
	<div class="box">
		{#each vm.tiers.emergency as item (item.id)}
			<div class="line">{item.text}</div>
		{/each}
	</div>
</div>

<style>
	.emergency {
		position: absolute;
		inset: 0;
		z-index: 10;
		overflow: hidden;
		background: #c62828;
		color: #fff;
		/* Base size in design pixels before --ui-scale. Short text, then long, then xlong. */
		--s: 44px;
	}
	.pulse {
		position: absolute;
		inset: 0;
		background: #7a1010;
		opacity: 0;
		animation: emergency-pulse 2s ease-in-out infinite;
	}
	@keyframes emergency-pulse {
		0%,
		100% {
			opacity: 0;
		}
		50% {
			opacity: 0.7;
		}
	}
	.box {
		position: absolute;
		left: 50%;
		top: 50%;
		width: 1920px;
		height: 1200px;
		transform: translate(-50%, -50%) scale(var(--fit, 0.666667));
		padding: 60px 80px;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 0.2em;
		text-align: center;
		font-family: 'Jost', sans-serif;
		font-weight: 500;
		font-size: calc(var(--s) * var(--ui-scale, 1));
		line-height: 1.08;
	}
	.line {
		max-width: 100%;
		text-wrap: balance;
		overflow-wrap: anywhere;
	}

	.rows-1 {
		--s: 180px;
	}
	.rows-2 {
		--s: 150px;
	}
	.rows-3 {
		--s: 115px;
	}
	.rows-4 {
		--s: 87px;
	}
	.rows-5 {
		--s: 70px;
	}
	.rows-6 {
		--s: 58px;
	}
	.rows-7 {
		--s: 50px;
	}
	.rows-8 {
		--s: 44px;
	}
	.rows-1.long {
		--s: 125px;
	}
	.rows-2.long {
		--s: 125px;
	}
	.rows-3.long {
		--s: 100px;
	}
	.rows-4.long {
		--s: 80px;
	}
	.rows-5.long {
		--s: 62px;
	}
	.rows-6.long {
		--s: 54px;
	}
	.rows-7.long {
		--s: 48px;
	}
	.rows-8.long {
		--s: 42px;
	}
	.rows-1.xlong {
		--s: 90px;
	}
	.rows-2.xlong {
		--s: 90px;
	}
	.rows-3.xlong {
		--s: 70px;
	}
	.rows-4.xlong {
		--s: 56px;
	}
	.rows-5.xlong {
		--s: 56px;
	}
	.rows-6.xlong {
		--s: 52px;
	}
	.rows-7.xlong {
		--s: 46px;
	}
	.rows-8.xlong {
		--s: 40px;
	}
</style>
