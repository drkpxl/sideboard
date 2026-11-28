<script lang="ts">
	/**
	 * Morning screen. Props: `{ vm: Viewmodel }`.
	 * Hero block: the countdown (`.m-countdown`). Act now (`vm.tiers.actNow`) replaces it
	 * with `ActNowHero` in the same grid cell.
	 */
	import type { Viewmodel } from '#lib/types.ts';
	import { clockText, countdownText } from '#lib/client/clock.svelte.ts';
	import Rail from '#lib/components/parts/Rail.svelte';
	import AgendaRows from '#lib/components/parts/AgendaRows.svelte';
	import Bars from '#lib/components/parts/Bars.svelte';
	import BirdCard from '#lib/components/parts/BirdCard.svelte';
	import ActNowHero from '#lib/components/tiers/ActNowHero.svelte';

	let { vm }: { vm: Viewmodel } = $props();

	const m = $derived(vm.morning);
	const paint = $derived(vm.layout.morning);
	const S = $derived(vm.strings);
	const railParts = $derived([
		clockText(vm, true),
		...(vm.rail.sunrise ? [`${S.sunrise} ${vm.rail.sunrise}`] : []),
		...(vm.rail.sunset ? [`${S.sunset} ${vm.rail.sunset}`] : [])
	]);
	const acting = $derived(vm.tiers.actNow.length > 0);
</script>

<div class="{vm.layout.classes} morning">
	<Rail left={vm.layout.dateLine} parts={railParts} />
	<div class="m-body">
		{#if acting}
			<div class="hero-slot m-hero"><ActNowHero {vm} /></div>
		{:else}
			<div class="m-countdown">
				<div class="sec-label">{m.countdown.label}</div>
				<div class="clock num">{m.countdown.clock}</div>
				<div class="sub">
					<div class="who">{m.countdown.name}</div>
					<div class="in">{countdownText(vm)}</div>
				</div>
			</div>
		{/if}
		<div class="card m-agenda">
			<div class="sec-label">{S.thenToday}</div>
			<AgendaRows rows={m.agenda} allDay={S.allDay} empty={S.nothingElse} />
		</div>
		<div class="m-advice">
			<div class="sec-label">{S.takeWithYou}</div>
			<div class="text">{m.advice}</div>
		</div>
		<div class="m-stats">
			<div class="tile" class:alerting={paint.tempAlerting}>
				<div class="cap top">{S.temperature}</div>
				<div class="pair">
					<div class="stack"><div class="v num">{m.temperature.out ?? '—'}°</div><div class="cap">{S.outside}</div></div>
					<div class="stack"><div class="v num dim">{m.temperature.in ?? '—'}°</div><div class="cap">{S.inside}</div></div>
				</div>
			</div>
			<div class="tile" class:alerting={paint.aqiAlerting}>
				<div class="cap top">{S.airQuality}</div>
				<div class="pair">
					<div class="stack"><div class="v num">{m.aqi.out ?? '—'}</div><div class="cap">{S.outside}</div></div>
					<div class="stack"><div class="v num dim">{m.aqi.in ?? '—'}</div><div class="cap">{S.inside}</div></div>
				</div>
			</div>
			<div class="tile">
				<div class="cap top">{S.rainToday}</div>
				<div class="stack">
					<div class="v num">{m.rain.prob != null ? `${m.rain.prob}%` : '—'}</div>
					<div class="cap">{m.rain.peak ? `${S.peaks} ${m.rain.peak}` : S.chanceOfRain}</div>
				</div>
			</div>
			<div class="tile power">
				<div class="head">
					<div class="cap">{S.powerToday}</div>
					<div class="total num">{paint.powerTotal}<small>{m.power.unit}</small></div>
				</div>
				<Bars values={paint.powerBars} />
				<div class="axis"><span>{paint.axisStart}</span><span>{paint.powerNow ?? ''}</span></div>
			</div>
		</div>
	</div>
	<div class="m-footer" class:empty={!m.bins && !m.commute && !m.bird}>
		<div class="m-foot-left">
			{#if m.bins}
				<div class="dot"></div>
				<div>{m.bins}</div>
			{:else if m.commute}
				<div class="m-commute">
					{#if paint.commuteIconPath}
						<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d={paint.commuteIconPath} /></svg>
					{/if}
					<span class="m-commute-text"
						>{m.commute.text}{#if m.commute.route}{' '}<span class="route">{m.commute.route}</span>{/if}</span
					>
				</div>
			{/if}
		</div>
		<div class="m-foot-right">
			{#if m.bird}<BirdCard bird={m.bird} label={S.latestBird} variant="small" />{/if}
		</div>
	</div>
</div>
