<script lang="ts">
	/**
	 * Evening screen. Props: `{ vm: Viewmodel }`.
	 * Hero block: the tomorrow agenda column (`.e-left`, agenda and the before-bed or bird box).
	 * Act now (`vm.tiers.actNow`) replaces the whole column with `ActNowHero`.
	 */
	import type { Viewmodel } from '#lib/types.ts';
	import { clockText } from '#lib/client/clock.svelte.ts';
	import Rail from '#lib/components/parts/Rail.svelte';
	import AgendaRows from '#lib/components/parts/AgendaRows.svelte';
	import Bars from '#lib/components/parts/Bars.svelte';
	import BirdCard from '#lib/components/parts/BirdCard.svelte';
	import ActNowHero from '#lib/components/tiers/ActNowHero.svelte';

	let { vm }: { vm: Viewmodel } = $props();

	const e = $derived(vm.evening);
	const paint = $derived(vm.layout.evening);
	const S = $derived(vm.strings);
	const railParts = $derived([
		clockText(vm, true),
		...(vm.rail.tempIn != null ? [`${vm.rail.tempIn}° ${S.railIn}`] : []),
		...(vm.rail.tempOut != null ? [`${vm.rail.tempOut}° ${S.railOut}`] : [])
	]);
	const acting = $derived(vm.tiers.actNow.length > 0);
</script>

<div class="{vm.layout.classes} evening">
	<Rail left={vm.layout.dateLine} parts={railParts} />
	<div class="e-body">
		{#if acting}
			<div class="e-left hero-slot"><ActNowHero {vm} /></div>
		{:else}
			<div class="e-left">
				<div class="sec-label">{S.tomorrow} — {e.tomorrowName}</div>
				<AgendaRows rows={e.agenda} allDay={S.allDay} empty={S.nothingScheduled} />
				{#if e.prep}
					<div class="e-prep">
						<div class="sec-label">{S.beforeBed}</div>
						<div class="prep-text">{e.prep}</div>
					</div>
				{:else if e.bird}
					<div class="e-prep bird-card"><BirdCard bird={e.bird} label={S.latestBird} variant="evening" /></div>
				{/if}
			</div>
		{/if}
		<div class="e-right">
			<div class="card e-card" class:alerting={paint.overnightAlerting}>
				<div class="sec-label">{S.overnight}</div>
				<div class="big">{e.overnight.main || '—'}</div>
				{#if e.overnight.sub}<div class="sub">{e.overnight.sub}</div>{/if}
			</div>
			<div class="card e-card">
				<div class="sec-label">{S.tomorrow}</div>
				<div class="big">{e.tomorrow.main || '—'}</div>
				{#if e.tomorrow.sub}<div class="sub">{e.tomorrow.sub}</div>{/if}
			</div>
			<div class="card e-usage">
				<div class="chart">
					<div class="head">
						<div class="sec-label">{S.powerToday}</div>
						<div class="total num">{paint.powerTotal}<small>{e.power.unit}</small></div>
					</div>
					<Bars values={paint.powerBars} />
				</div>
				<div class="chart">
					<div class="head">
						<div class="sec-label">{S.waterToday}</div>
						<div class="total num">{paint.waterTotal}<small>{e.water.unit}</small></div>
					</div>
					<Bars values={paint.waterBars} water />
					<div class="axis"><span>{paint.axisStart}</span><span>{paint.axisEnd}</span></div>
				</div>
				{#if e.gas && paint.gasTotal !== null}
					<div class="chart gas">
						<div class="head">
							<div class="sec-label">{S.gasToday}</div>
							<div class="total num">{paint.gasTotal}<small>{e.gas.unit}</small></div>
						</div>
					</div>
				{/if}
			</div>
		</div>
	</div>
</div>
