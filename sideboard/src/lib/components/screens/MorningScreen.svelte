<script lang="ts">
	/**
	 * Morning screen. Props: `{ vm: Viewmodel }`.
	 * Left door: the departure clock, the countdown and the name. Then the take with you drawer, the
	 * agenda, four small drawers of readings and the foot drawer with the bins or commute line. The Act now
	 * card, when there is one, sits above `.body`; the body is a size container and the stylesheet steps
	 * this screen down with container queries. Nothing is measured in script.
	 */
	import type { Viewmodel } from '#lib/types.ts';
	import { clockText, countdownText } from '#lib/client/clock.svelte.ts';
	import Rail from '#lib/components/parts/Rail.svelte';
	import AgendaRows from '#lib/components/parts/AgendaRows.svelte';
	import Bars from '#lib/components/parts/Bars.svelte';
	import ActNowCard from '#lib/components/tiers/ActNowCard.svelte';

	let { vm }: { vm: Viewmodel } = $props();

	const m = $derived(vm.morning);
	const paint = $derived(vm.layout.morning);
	const S = $derived(vm.strings);
	const acting = $derived(vm.layout.actNow.lines.length > 0);
</script>

<div class="pg {vm.layout.classes}" data-screen="morning">
	<Rail left={vm.layout.dateLine} clock={clockText(vm, true)} parts={paint.railParts} />
	{#if acting}<ActNowCard {vm} />{/if}
	<main class="body">
		<div class="g mor">
			<section class="pn door dep">
				<div class="lab">{m.countdown.label}</div>
				<div class="line">
					<div class="clock">{m.countdown.clock}</div>
					<div class="who">
						<span class="in">{countdownText(vm)}</span>
						<span class="name">{m.countdown.name}</span>
					</div>
				</div>
			</section>
			<section class="pn advice">
				<div class="lab">{S.takeWithYou}</div>
				<p>{paint.advice}</p>
			</section>
			<section class="pn agenda">
				<div class="lab">{S.thenToday}</div>
				<AgendaRows rows={paint.agenda} empty={S.nothingElse} />
			</section>
			<div class="stats">
				<section class="pn st" class:alerting={paint.tempAlerting}>
					<div class="lab">{S.temperature}</div>
					<div class="pair">
						<span class="p"><b>{paint.tempOut}</b><small>{S.outside}</small></span>
						<span class="p dim"><b>{paint.tempIn}</b><small>{S.inside}</small></span>
					</div>
				</section>
				<section class="pn st" class:alerting={paint.aqiAlerting}>
					<div class="lab">{S.airQuality}</div>
					<div class="pair">
						<span class="p"><b>{paint.aqiOut}</b><small>{S.outside}</small></span>
						<span class="p dim"><b>{paint.aqiIn}</b><small>{S.inside}</small></span>
					</div>
				</section>
				<section class="pn st">
					<div class="lab">{S.rainToday}</div>
					<div class="pair">
						<span class="p"><b>{paint.rainProb}</b><small>{paint.rainCaption}</small></span>
					</div>
				</section>
				<section class="pn st pw">
					<div class="lab">{S.powerToday}</div>
					<div class="pwrow">
						<span class="p"><b>{paint.powerTotal}</b><small>{m.power.unit}</small></span>
						<Bars values={paint.powerBars} />
					</div>
					<div class="axis"><span>{paint.axisStart}</span><span>{paint.powerNow ?? ''}</span></div>
				</section>
			</div>
			<section class="pn foot">
				{#if paint.bins}
					<i class="sq"></i><span>{paint.bins}</span>
				{:else if m.commute}
					<i class="sq"></i><span>{m.commute.text}{#if m.commute.route}{' '}{m.commute.route}{/if}</span>
				{/if}
			</section>
		</div>
	</main>
</div>
