<script lang="ts">
	/**
	 * Ambient screen: two doors and a long drawer. Props: `{ vm: Viewmodel }`.
	 * Paints `vm.layout.ambient` as given. Left door: the outside temperature as the hero and the
	 * condition at the foot. Right door: the inside temperature, then wind and humidity. Long drawer: the
	 * next event. The Act now card, when there is one, sits above `.body`; the body is a size container
	 * and the stylesheet steps this screen down with container queries. Nothing is measured in script.
	 * The hero takes `uiScale` in CSS (see board.css).
	 */
	import type { Viewmodel } from '#lib/types.ts';
	import { clockText } from '#lib/client/clock.svelte.ts';
	import Rail from '#lib/components/parts/Rail.svelte';
	import ActNowCard from '#lib/components/tiers/ActNowCard.svelte';

	let { vm }: { vm: Viewmodel } = $props();

	const paint = $derived(vm.layout.ambient);
	const acting = $derived(vm.layout.actNow.lines.length > 0);
</script>

<div class="pg {vm.layout.classes}" data-screen="ambient">
	<Rail left={vm.layout.dateLine} clock={clockText(vm, true)} parts={paint.railParts} />
	{#if acting}<ActNowCard {vm} />{/if}
	<main class="body">
		<div class="g amb">
			<section class="pn door">
				<div class="lab">{vm.strings.outside}</div>
				<div class="hero" class:wide={paint.tempSize === 'wide'}>{paint.temp}</div>
				{#if paint.condition}<div class="cond">{paint.condition}</div>{/if}
			</section>
			<section class="pn side">
				<div class="inside"><div class="v">{paint.inside ?? ''}</div></div>
				<div class="pairrow">
					<div class="m">
						<div class="lab">{paint.windLabel}</div>
						<div class="v">{paint.wind}</div>
					</div>
					<div class="m">
						<div class="lab">{paint.humidityLabel}</div>
						<div class="v">{paint.humidity}</div>
					</div>
				</div>
			</section>
			<section class="pn next">
				{#if paint.next}
					<span class="lab">{paint.nextLabel}</span>
					<span class="t">{paint.next}</span>
				{/if}
			</section>
		</div>
	</main>
</div>
