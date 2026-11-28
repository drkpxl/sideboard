<script lang="ts">
	/**
	 * Night screen. Props: `{ vm: Viewmodel }`.
	 * Hero block: the clock and the temperatures line (`.n-clock`, `.n-temps`).
	 * Act now (`vm.tiers.actNow`) replaces just those two with `ActNowHero`.
	 */
	import type { Viewmodel } from '#lib/types.ts';
	import { clockText } from '#lib/client/clock.svelte.ts';
	import BirdCard from '#lib/components/parts/BirdCard.svelte';
	import ActNowHero from '#lib/components/tiers/ActNowHero.svelte';

	let { vm }: { vm: Viewmodel } = $props();

	const n = $derived(vm.night);
	const S = $derived(vm.strings);
	const temps = $derived(
		[
			...(n.tempIn != null ? [`${n.tempIn}° ${S.insideWord}`] : []),
			...(n.tempOut != null ? [`${n.tempOut}° ${S.outsideWord}`] : [])
		].join('\u00a0·\u00a0')
	);
	const acting = $derived(vm.tiers.actNow.length > 0);
</script>

<div class="{vm.layout.classes} night">
	<div class="n-body">
		{#if acting}
			<div class="hero-slot n-hero"><ActNowHero {vm} /></div>
		{:else}
			<div class="n-clock num">{clockText(vm, false)}</div>
			<div class="n-temps">{temps}</div>
		{/if}
		{#if n.condition}<div class="n-cond">{n.condition}</div>{/if}
		{#if n.closure}<div class="n-closure" class:open={n.closure.open}>{n.closure.text}</div>{/if}
		{#if n.bird}<BirdCard bird={n.bird} label={S.latestBird} variant="night" />{/if}
		{#if n.firstUp}<div class="n-first">{n.firstUp}</div>{/if}
	</div>
</div>
