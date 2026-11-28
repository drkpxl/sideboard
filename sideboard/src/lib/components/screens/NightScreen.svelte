<script lang="ts">
	/**
	 * Night screen. Props: `{ vm: Viewmodel }`.
	 * Hero block: the clock and the temperatures line (`.n-clock`, `.n-temps`).
	 * Act now (`vm.layout.actNow.lines`) replaces just those two with `ActNowHero`.
	 */
	import type { Viewmodel } from '#lib/types.ts';
	import { clockText } from '#lib/client/clock.svelte.ts';
	import BirdCard from '#lib/components/parts/BirdCard.svelte';
	import ActNowHero from '#lib/components/tiers/ActNowHero.svelte';

	let { vm }: { vm: Viewmodel } = $props();

	const n = $derived(vm.night);
	const paint = $derived(vm.layout.night);
	const S = $derived(vm.strings);
	const acting = $derived(vm.layout.actNow.lines.length > 0);
</script>

<div class="{vm.layout.classes} night" data-screen="night">
	<div class="n-body">
		{#if acting}
			<div class="hero-slot n-hero"><ActNowHero {vm} /></div>
		{:else}
			<div class="n-clock num">{clockText(vm, false)}</div>
			<div class="n-temps">{paint.tempsLine}</div>
		{/if}
		{#if paint.condition}<div class="n-cond">{paint.condition}</div>{/if}
		{#if n.closure}<div class="n-closure" class:open={n.closure.open}>{n.closure.text}</div>{/if}
		{#if n.bird}<BirdCard bird={n.bird} label={S.latestBird} variant="night" compact={acting} />{/if}
		{#if n.firstUp}<div class="n-first">{n.firstUp}</div>{/if}
	</div>
</div>
