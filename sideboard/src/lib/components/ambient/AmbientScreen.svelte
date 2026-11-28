<script lang="ts">
	/**
	 * Ambient screen (D6, D7). Props: `{ vm: Viewmodel }`.
	 * Paints `vm.layout.ambient` as given: the outside temperature is the hero, wind and humidity
	 * are the supporting values, the condition and the inside line are quiet text, and the next
	 * event is one line at the bottom. When Act now has lines, the Act now hero takes the hero
	 * region and the outside temperature moves into the supporting row.
	 * Every size inside the screen (not the rail) is `calc(<design px> * var(--ui-scale, 1))`.
	 * Hero size at scale 1.0: 500 design px (460 when the server says `wide`).
	 */
	import type { Viewmodel } from '#lib/types.ts';
	import { clockText } from '#lib/client/clock.svelte.ts';
	import Rail from '#lib/components/parts/Rail.svelte';
	import ActNowHero from '#lib/components/tiers/ActNowHero.svelte';

	let { vm }: { vm: Viewmodel } = $props();

	const paint = $derived(vm.layout.ambient);
	const acting = $derived(vm.layout.actNow.lines.length > 0);
</script>

<div class="screen ambient" data-screen="ambient">
	<Rail left={vm.layout.dateLine} parts={[clockText(vm, true), ...paint.railParts]} />
	<div class="body">
		{#if acting}
			<div class="hero-slot slot"><ActNowHero {vm} /></div>
		{:else}
			<div class="hero-wrap">
				<div class="hero num" class:wide={paint.tempSize === 'wide'}>{paint.temp}</div>
			</div>
		{/if}
		<div class="support">
			{#if acting}
				<div class="stat">
					<div class="v num">{paint.temp}</div>
					<div class="cap">{vm.strings.outside}</div>
				</div>
			{/if}
			<div class="stat">
				<div class="v num">{paint.wind}</div>
				<div class="cap">{paint.windLabel}</div>
			</div>
			<div class="stat">
				<div class="v num">{paint.humidity}</div>
				<div class="cap">{paint.humidityLabel}</div>
			</div>
		</div>
		<div class="quiet">
			{#if paint.condition}<span>{paint.condition}</span>{/if}
			{#if paint.inside}<span>{paint.inside}</span>{/if}
		</div>
		<div class="next">
			{#if paint.next}
				<span class="cap">{paint.nextLabel}</span>
				<span class="line num">{paint.next}</span>
			{/if}
		</div>
	</div>
</div>

<style>
	.body {
		flex: 1;
		min-height: 0;
		display: flex;
		flex-direction: column;
		align-items: center;
		padding: calc(16px * var(--ui-scale, 1)) calc(65px * var(--ui-scale, 1)) calc(30px * var(--ui-scale, 1));
		gap: calc(18px * var(--ui-scale, 1));
		color: var(--ink);
	}
	.hero-wrap {
		flex: 1;
		min-height: 0;
		display: flex;
		align-items: center;
		justify-content: center;
		max-width: 100%;
	}
	.hero {
		font-size: calc(500px * var(--ui-scale, 1));
		line-height: 0.8;
		font-weight: 400;
		letter-spacing: -0.03em;
		white-space: nowrap;
	}
	.hero.wide {
		font-size: calc(460px * var(--ui-scale, 1));
	}
	.slot {
		align-self: stretch;
		min-height: 520px;
		flex: 1;
	}
	.support {
		flex: none;
		display: flex;
		justify-content: center;
		gap: calc(110px * var(--ui-scale, 1));
	}
	.stat {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: calc(8px * var(--ui-scale, 1));
	}
	.v {
		font-size: calc(88px * var(--ui-scale, 1));
		line-height: 1;
		white-space: nowrap;
	}
	.cap {
		font-size: calc(24px * var(--ui-scale, 1));
		font-weight: 500;
		letter-spacing: 0.18em;
		text-transform: uppercase;
		color: var(--caption);
		white-space: nowrap;
	}
	.quiet {
		flex: none;
		min-height: calc(56px * var(--ui-scale, 1));
		display: flex;
		justify-content: center;
		gap: calc(48px * var(--ui-scale, 1));
		font-family: 'Jost', sans-serif;
		font-size: calc(44px * var(--ui-scale, 1));
		line-height: 1.25;
		font-weight: 300;
		color: var(--ink-mid);
		white-space: nowrap;
	}
	.next {
		flex: none;
		align-self: stretch;
		min-height: calc(72px * var(--ui-scale, 1));
		display: flex;
		align-items: baseline;
		justify-content: center;
		gap: calc(24px * var(--ui-scale, 1));
		padding-top: calc(14px * var(--ui-scale, 1));
		border-top: 2px solid rgba(138, 122, 102, 0.25);
	}
	.next .line {
		min-width: 0;
		font-size: calc(44px * var(--ui-scale, 1));
		line-height: 1.25;
		color: var(--ink);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
</style>
