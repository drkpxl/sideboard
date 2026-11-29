<script lang="ts">
	/**
	 * The v3 calm screen, direction D (The Sign): dark, one giant hero word or
	 * number, a short sub, then a stat row. The composition comes from the model
	 * and arrives on `vm.llm`. Safety (emergency and act-now tiers) is rendered
	 * by Board above this layer and preempts it.
	 */
	import type { LlmView } from '#lib/types.ts';
	import { clock } from '#lib/client/clock.svelte.ts';

	let { llm }: { llm: LlmView } = $props();

	const hero = $derived(llm.composition?.cards.find((c) => c.role === 'hero') ?? null);
	const rest = $derived(llm.composition?.cards.filter((c) => c.role !== 'hero') ?? []);
	const footer = $derived(llm.composition?.footer ?? '');
	const fill = $derived(llm.composition?.fill ?? 'roomy');

	function clockText(): string {
		const d = new Date(clock.nowMs ?? Date.now());
		return new Intl.DateTimeFormat('en-US', {
			hour: 'numeric',
			minute: '2-digit',
			hour12: true
		}).format(d);
	}
	const stamp = $derived(clockText());
	const composedAt = $derived(
		llm.at ? new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' }).format(new Date(llm.at)) : null
	);
</script>

<div class="sign" class:light={llm.lightWindow} class:fill-full={fill === 'full'} class:fill-tight={fill === 'tight'} data-screen="sign">
	<header class="top">
		<div class="clock">{stamp}</div>
		<div class="stamp">{composedAt ? `composed ${composedAt}` : ''}</div>
	</header>

	{#if llm.status === 'error'}
		<section class="pane model-down">
			<div class="hero-word dim">MODEL</div>
			<div class="sub">The model is not answering right now</div>
			<div class="err">{llm.error ?? ''}</div>
			{#if rest.length}
				<div class="row">
					{#each rest.slice(0, 4) as c (c.head)}
						<div class="stat"><div class="n">{c.head}</div><div class="l">{c.label || c.sub}</div></div>
					{/each}
				</div>
			{/if}
		</section>
	{:else if hero}
		<section class="pane">
			<div class="hero-word">{hero.head}</div>
			{#if hero.sub}<div class="sub">{hero.sub}</div>{/if}
			{#if rest.length}
				<div class="row">
					{#each rest.slice(0, 4) as c (c.head)}
						<div class="stat">
							<div class="n">{c.head}</div>
							<div class="l">{c.role === 'line' ? c.sub : c.label}</div>
						</div>
					{/each}
				</div>
			{/if}
		</section>
	{:else}
		<section class="pane">
			<div class="hero-word dim">{llm.status === 'live' ? 'QUIET' : 'WAKING'}</div>
			<div class="sub">{llm.status === 'live' ? 'Nothing worth the wall right now' : 'Asking the model what matters'}</div>
		</section>
	{/if}

	<footer class="foot">
		<span>{footer}</span>
		<span>sideboard</span>
	</footer>
</div>

<style>
	.sign {
		position: absolute;
		inset: 0;
		display: flex;
		flex-direction: column;
		background: #101014;
		color: #f5f2ea;
		font-family: 'Jost', 'Work Sans', system-ui, sans-serif;
		padding: 84px 96px;
		box-sizing: border-box;
		z-index: 2;
	}
	/* Light mode: 15 minutes after sunrise and 15 before sunset. Paper white, near-black text. */
	.sign.light {
		background: #faf7f0;
		color: #1d1a16;
	}
	.sign.light .clock,
	.sign.light .stamp,
	.sign.light .sub,
	.sign.light .stat .l,
	.sign.light .foot {
		color: var(--dim);
	}
	.sign.light .hero-word.dim {
		color: var(--dim);
	}
	.sign.light .row {
		border-top-color: #1d1a16;
	}
	.sign.light {
		--rule: #1d1a16;
	}
	.sign.light .err {
		color: #9a3b1e;
	}
	/* Brighter at night, darker by day: the mode owns the dim text colour. */
	:global(html:has(.sign.light)) .sign,
	:global(body:has(.sign.light)) .sign {
		--dim: #6f675c;
	}
	.sign {
		--dim: #a8a49b;
	}
	:global(html:has(.sign)), :global(body:has(.sign)) {
		background: #101014;
	}
	:global(html:has(.sign.light)), :global(body:has(.sign.light)) {
		background: #faf7f0;
	}
	.top {
		display: flex;
		justify-content: space-between;
		align-items: baseline;
	}
	.clock {
		font-size: 96px;
		font-weight: 300;
		color: var(--dim);
	}
	.stamp {
		font-size: 40px;
		letter-spacing: 0.2em;
		text-transform: uppercase;
		color: var(--dim);
	}
	.pane {
		flex: 1;
		display: flex;
		flex-direction: column;
		justify-content: center;
		gap: 56px;
		min-height: 0;
	}
	.hero-word {
		font-size: 340px;
		font-weight: 700;
		line-height: 0.95;
		letter-spacing: -0.01em;
		overflow-wrap: anywhere;
		max-height: 100%;
		overflow: hidden;
	}
	.hero-word.dim {
		color: var(--dim);
	}
	.sub {
		font-size: 88px;
		font-weight: 400;
		color: var(--dim);
		max-height: 100%;
		overflow: hidden;
	}
	.err {
		font-size: 44px;
		color: #b0764a;
		max-width: 1400px;
	}
	.row {
		display: flex;
		gap: 110px;
		border-top: 4px solid var(--rule, #2a2a31);
		padding-top: 48px;
		flex-wrap: wrap;
		flex: none;
		min-height: 0;
	}
	.stat {
		min-width: 0;
		overflow: hidden;
	}
	.stat .n {
		font-size: 150px;
		font-weight: 600;
		white-space: nowrap;
		text-overflow: clip;
		overflow: hidden;
	}
	.stat .l {
		font-size: 44px;
		letter-spacing: 0.14em;
		text-transform: uppercase;
		color: var(--dim);
		margin-top: 10px;
	}
	.foot {
		display: flex;
		justify-content: space-between;
		font-size: 40px;
		color: var(--dim);
		letter-spacing: 0.08em;
		text-transform: uppercase;
	}
	/* The model picks how full the wall is. full: hero dominates the height. tight: pack smaller. */
	.sign.fill-full .pane {
		justify-content: space-evenly;
		gap: 24px;
		overflow: hidden;
	}
	.sign.fill-full .hero-word {
		font-size: 560px;
		max-height: 560px;
	}
	.sign.fill-full .sub {
		font-size: 110px;
		max-height: 220px;
	}
	.sign.fill-full .stat .n {
		font-size: 190px;
		max-height: 200px;
	}
	.sign.fill-full .stat .l {
		font-size: 52px;
	}
	.sign.fill-full .row {
		gap: 140px;
		padding-top: 56px;
	}
	.sign.fill-tight .pane {
		gap: 36px;
	}
	.sign.fill-tight .hero-word {
		font-size: 200px;
	}
	.sign.fill-tight .sub {
		font-size: 64px;
	}
	.sign.fill-tight .stat .n {
		font-size: 110px;
	}
	.sign.fill-tight .stat .l {
		font-size: 36px;
	}
	.sign.fill-tight .row {
		gap: 80px;
		padding-top: 32px;
	}
</style>
