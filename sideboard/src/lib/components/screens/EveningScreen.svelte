<script lang="ts">
	/**
	 * Evening screen. Props: `{ vm: Viewmodel }`.
	 * Left door: tomorrow's agenda, with the before bed drawer under it. Right: overnight, tomorrow, then
	 * power, water and gas. The Act now card, when there is one, sits above `.body`; the body is a size
	 * container and the stylesheet steps this screen down with container queries (the usage charts go
	 * first). Nothing is measured in script.
	 */
	import type { Viewmodel } from '#lib/types.ts';
	import { clockText } from '#lib/client/clock.svelte.ts';
	import Rail from '#lib/components/parts/Rail.svelte';
	import AgendaRows from '#lib/components/parts/AgendaRows.svelte';
	import Bars from '#lib/components/parts/Bars.svelte';
	import ActNowCard from '#lib/components/tiers/ActNowCard.svelte';

	let { vm }: { vm: Viewmodel } = $props();

	const e = $derived(vm.evening);
	const paint = $derived(vm.layout.evening);
	const S = $derived(vm.strings);
	const acting = $derived(vm.layout.actNow.lines.length > 0);
</script>

<div class="pg {vm.layout.classes}" data-screen="evening">
	<Rail left={vm.layout.dateLine} clock={clockText(vm, true)} parts={paint.railParts} />
	{#if acting}<ActNowCard {vm} />{/if}
	<main class="body">
		<div class="g eve">
			<section class="pn door agenda">
				<div class="lab">{paint.heading}</div>
				<AgendaRows rows={paint.agenda} empty={S.nothingScheduled} />
			</section>
			<section class="pn prep">
				{#if paint.prep}
					<div class="lab">{S.beforeBed}</div>
					<p>{paint.prep}</p>
				{/if}
			</section>
			<section class="pn wx on" class:alerting={paint.overnightAlerting}>
				<div class="lab">{S.overnight}</div>
				<div class="big {paint.overnightSize}">{e.overnight.main}</div>
				{#if e.overnight.sub}<div class="sub">{e.overnight.sub}</div>{/if}
			</section>
			<section class="pn wx tm">
				<div class="lab">{S.tomorrow}</div>
				<div class="big num">{e.tomorrow.main}</div>
				{#if e.tomorrow.sub}<div class="sub">{e.tomorrow.sub}</div>{/if}
			</section>
			<section class="pn usage">
				<div class="u">
					<div class="uh">
						<span class="lab">{S.powerToday}</span>
						<span class="tot"><b>{paint.powerTotal}</b><small>{e.power.unit}</small></span>
					</div>
					<Bars values={paint.powerBars} />
				</div>
				<div class="u">
					<div class="uh">
						<span class="lab">{S.waterToday}</span>
						<span class="tot"><b>{paint.waterTotal}</b><small>{e.water.unit}</small></span>
					</div>
					<Bars values={paint.waterBars} water />
					<div class="axis"><span>{paint.axisStart}</span><span>{paint.axisEnd}</span></div>
				</div>
				{#if e.gas && paint.gasTotal}
					<div class="u gas">
						<div class="uh">
							<span class="lab">{S.gasToday}</span>
							<span class="tot"><b>{paint.gasTotal}</b><small>{e.gas.unit}</small></span>
						</div>
					</div>
				{/if}
				{#if paint.markets && paint.markets.length > 0}
					<div class="u mkts">
						<div class="lab">{paint.marketsLabel}</div>
						<div class="mrow">
							{#each paint.markets as q}
								<span class="q"><b>{q.name}</b><span class="qv">{q.value}{#if q.change}<i class:down={q.change.startsWith('-')}>{q.change}</i>{/if}</span></span>
							{/each}
						</div>
					</div>
				{/if}
			</section>
		</div>
	</main>
</div>
