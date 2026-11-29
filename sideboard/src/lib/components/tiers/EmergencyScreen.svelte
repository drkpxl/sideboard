<script lang="ts">
	/**
	 * Emergency layer: an enamel sign. Props: `{ vm: Viewmodel }`. Mounted by Board at the `.board`
	 * level, outside `.stage`, so it covers the whole viewport on any aspect ratio.
	 *
	 * Markup: `.emergency[data-tier="emergency"][role="alert"]` (the red ground, fills the board) holds
	 * `.pulse` (the one animated layer: opacity only, one cycle in 2 seconds), `.rim` (the cream line
	 * 18 px inside the edge) and `.box`, a 1280 by 800 box centred and scaled by `--fit`, with one `.ln`
	 * per emergency. Text never animates. The size comes from `vm.layout.emergency.classes` in the
	 * board stylesheet. The text does not take `uiScale`: an emergency is always as large as it fits.
	 */
	import type { Viewmodel } from '#lib/types.ts';

	let { vm }: { vm: Viewmodel } = $props();
</script>

<div class="emergency {vm.layout.emergency.classes}" data-tier="emergency" role="alert">
	<div class="pulse"></div>
	<div class="rim"></div>
	<div class="box">
		<div class="lines">
			{#each vm.tiers.emergency as item (item.id)}
				<div class="ln">{item.text}</div>
			{/each}
		</div>
	</div>
</div>
