<script lang="ts">
	/**
	 * The Act now card. Props: `{ vm: Viewmodel }`. Paints `vm.layout.actNow` as the server sent it:
	 * one `.ln` per line, then the `.more` line when it is not null. It has one fixed place, directly
	 * under the top rail on every screen (at the top on night), and does not replace any block.
	 *
	 * Type: the server sends `classes` (`rows-N`, plus `long` or `xlong`) and `longest` (the characters in
	 * the longest line). CSS does the sum: `--ch` goes into `clamp(64px, 1076px / (--ch * --k), --p)`, so a
	 * line that fits sets on one line at the largest size and one that does not wraps at 64 px. Nothing is
	 * measured in script. The offline line is painted by the same card.
	 */
	import type { Viewmodel } from '#lib/types.ts';

	let { vm }: { vm: Viewmodel } = $props();
	const paint = $derived(vm.layout.actNow);
</script>

<section class="act {paint.classes}" data-tier="act-now" style:--ch={paint.longest}>
	<div class="card">
		{#each paint.lines as line (line.id)}
			<div class="ln">{line.text}</div>
		{/each}
		{#if paint.more !== null}
			<div class="ln more">{paint.more}</div>
		{/if}
	</div>
</section>
