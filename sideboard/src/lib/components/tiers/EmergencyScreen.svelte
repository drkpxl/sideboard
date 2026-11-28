<script lang="ts">
	/**
	 * STUB, replaced by row R8. Covers every screen when `vm.tiers.emergency` has items.
	 *
	 * Props contract: `{ vm: Viewmodel }`. Nothing else. One line per `vm.tiers.emergency` item
	 * (keyed by `id`), `item.text` as given. Root element: a solid red layer that fills the stage
	 * (`position: absolute; inset: 0`) above every screen. The real version adds the pulse
	 * (one cycle per second or slower), the alarm and tap-to-silence.
	 */
	import type { Viewmodel } from '#lib/types.ts';

	let { vm }: { vm: Viewmodel } = $props();
</script>

<div class="emergency-stub" role="alert">
	{#each vm.tiers.emergency as item (item.id)}
		<div class="line">{item.text}</div>
	{/each}
</div>

<style>
	.emergency-stub {
		position: absolute;
		inset: 0;
		z-index: 10;
		background: #b3261e;
		color: #fff;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: calc(40px * var(--ui-scale, 1));
		padding: 0 80px;
		font-family: 'Jost', sans-serif;
		text-align: center;
	}
	.line {
		font-size: calc(150px * var(--ui-scale, 1));
		line-height: 1.05;
		font-weight: 500;
	}
</style>
