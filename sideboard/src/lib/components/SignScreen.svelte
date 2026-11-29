<script lang="ts">
	/**
	 * The v3 calm screen (The Sign): a fixed 1920x1200 architectural grid read
	 * from 15 feet away. Light mode by day (sunrise+15 to sunset-15), dark by
	 * night. Every zone has an explicit grid row budget so nothing can wrap onto
	 * a second row, collide with neighbors, or clip labels off the bottom.
	 * Safety (Emergency and Act now tiers) is rendered by Board above this layer.
	 */
	import type { LlmView } from '#lib/types.ts';
	import { clock } from '#lib/client/clock.svelte.ts';

	let { llm }: { llm: LlmView } = $props();

	const comp = $derived(llm.composition);
	const hero = $derived(comp?.hero ?? null);
	const focus = $derived(comp?.focus ?? null);
	const stats = $derived((comp?.stats ?? []).slice(0, 3));
	const footer = $derived(comp?.footer ?? '');

	function formatNow(): { time: string; date: string } {
		const d = new Date(clock.nowMs ?? Date.now());
		return {
			time: new Intl.DateTimeFormat('en-US', {
				hour: 'numeric',
				minute: '2-digit',
				hour12: true
			}).format(d),
			date: new Intl.DateTimeFormat('en-US', {
				weekday: 'short',
				month: 'short',
				day: 'numeric'
			}).format(d)
		};
	}

	const nowLabel = $derived(formatNow());
	const composedAt = $derived(
		llm.at
			? new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' }).format(new Date(llm.at))
			: null
	);

	function heroSizeClass(text: string): string {
		const n = Array.from(text).length;
		if (n <= 4) return 'sz-xl';
		if (n <= 6) return 'sz-lg';
		if (n <= 8) return 'sz-md';
		return 'sz-sm';
	}

	function focusSizeClass(text: string): string {
		const n = Array.from(text).length;
		if (n <= 16) return 'fz-lg';
		if (n <= 26) return 'fz-md';
		return 'fz-sm';
	}

	function statSizeClass(text: string): string {
		const n = Array.from(text).length;
		if (n <= 7) return 'vz-lg';
		if (n <= 10) return 'vz-md';
		return 'vz-sm';
	}

	const hasStats = $derived(stats.length > 0 && (llm.status === 'live' || llm.status === 'error'));
</script>

<div
	class="sign"
	class:light={llm.lightWindow}
	class:no-stats={!hasStats}
	data-screen="sign"
>
	<header class="top">
		<div class="top-left">
			<span class="clock">{nowLabel.time}</span>
			<span class="date">{nowLabel.date}</span>
		</div>
		<div class="stamp">{composedAt ? `updated ${composedAt}` : ''}</div>
	</header>

	{#if llm.status === 'error'}
		<section class="stage-main solo model-down">
			<div class="kicker">Model status</div>
			<div class="hero-value dim sz-lg">MODEL</div>
			<div class="hero-sub">The model is not answering right now</div>
			{#if llm.error}<div class="err">{llm.error}</div>{/if}
		</section>
	{:else if hero}
		{#if focus}
			<section class="stage-main split">
				<div class="hero-col">
					<div class="kicker">{hero.label}</div>
					<div class={`hero-value ${heroSizeClass(hero.value)}`}>{hero.value}</div>
					{#if hero.sub}<div class="hero-sub">{hero.sub}</div>{/if}
				</div>
				<div class="focus-col">
					<div class="kicker">{focus.label}</div>
					<div class={`focus-head ${focusSizeClass(focus.head)}`}>{focus.head}</div>
					{#if focus.sub}<div class="focus-sub">{focus.sub}</div>{/if}
				</div>
			</section>
		{:else}
			<section class="stage-main solo">
				<div class="kicker">{hero.label}</div>
				<div class={`hero-value ${heroSizeClass(hero.value)}`}>{hero.value}</div>
				{#if hero.sub}<div class="hero-sub">{hero.sub}</div>{/if}
			</section>
		{/if}
	{:else}
		<section class="stage-main solo">
			<div class="kicker">Sideboard</div>
			<div class="hero-value dim sz-lg">{llm.status === 'live' ? 'QUIET' : 'WAKING'}</div>
			<div class="hero-sub">
				{llm.status === 'live' ? 'Nothing worth the wall right now' : 'Asking the model what matters'}
			</div>
		</section>
	{/if}

	{#if hasStats}
		<section class="stats-row" style:--cols={stats.length}>
			{#each stats as s, i (`${i}-${s.label}`)}
				<div class="stat">
					<div class="stat-label">{s.label}</div>
					<div class={`stat-value ${statSizeClass(s.value)}`}>{s.value}</div>
					{#if s.note}<div class="stat-note">{s.note}</div>{/if}
				</div>
			{/each}
		</section>
	{/if}

	<footer class="foot">
		<span class="foot-text">{footer}</span>
		<span class="brand">sideboard</span>
	</footer>
</div>

<style>
	.sign {
		position: absolute;
		inset: 0;
		width: 1920px;
		height: 1200px;
		padding: 56px 76px;
		box-sizing: border-box;
		overflow: hidden;
		display: grid;
		grid-template-rows: 76px minmax(0, 1fr) 252px 52px;
		gap: 28px;
		font-family: 'Jost', 'Work Sans', system-ui, sans-serif;
		z-index: 2;

		/* Dark mode defaults (evening / night). */
		--bg: #101014;
		--fg: #f5f2ea;
		--label: #bab5ab;
		--sub: #cbc6bc;
		--dim: #8a857c;
		--rule: rgba(245, 242, 234, 0.2);
		--rule-soft: rgba(245, 242, 234, 0.12);
		--err: #d98d59;

		background: var(--bg);
		color: var(--fg);
	}

	.sign.no-stats {
		grid-template-rows: 76px minmax(0, 1fr) 52px;
	}

	/* Daytime light mode: sunrise + 15 min through sunset - 15 min. */
	.sign.light {
		--bg: #faf7f0;
		--fg: #181613;
		--label: #4f483f;
		--sub: #3f3932;
		--dim: #736a5e;
		--rule: rgba(24, 22, 19, 0.24);
		--rule-soft: rgba(24, 22, 19, 0.12);
		--err: #9a3b1e;
	}

	:global(html:has(.sign)),
	:global(body:has(.sign)) {
		background: #101014;
	}
	:global(html:has(.sign.light)),
	:global(body:has(.sign.light)) {
		background: #faf7f0;
	}

	/* ------------------------------------------------ Row 1: Header */
	.top {
		display: flex;
		justify-content: space-between;
		align-items: baseline;
		gap: 32px;
		min-width: 0;
		overflow: hidden;
	}
	.top-left {
		display: flex;
		align-items: baseline;
		gap: 28px;
		min-width: 0;
	}
	.clock {
		font-size: 68px;
		font-weight: 400;
		line-height: 1;
		color: var(--fg);
		white-space: nowrap;
	}
	.date {
		font-size: 40px;
		font-weight: 400;
		line-height: 1;
		color: var(--label);
		white-space: nowrap;
	}
	.stamp {
		font-size: 28px;
		font-weight: 500;
		letter-spacing: 0.16em;
		text-transform: uppercase;
		color: var(--dim);
		white-space: nowrap;
	}

	/* ------------------------------------------------ Row 2: Main Stage */
	.stage-main {
		min-width: 0;
		min-height: 0;
		overflow: hidden;
	}

	.stage-main.split {
		display: grid;
		grid-template-columns: minmax(0, 1fr) minmax(0, 1.05fr);
		gap: 64px;
		align-items: center;
	}

	.stage-main.solo {
		display: flex;
		flex-direction: column;
		justify-content: center;
		gap: 18px;
	}

	.hero-col,
	.focus-col {
		min-width: 0;
		min-height: 0;
		display: flex;
		flex-direction: column;
		justify-content: center;
		gap: 18px;
		overflow: hidden;
	}

	.focus-col {
		border-left: 3px solid var(--rule);
		padding-left: 60px;
	}

	.kicker {
		font-size: 38px;
		font-weight: 600;
		line-height: 1.1;
		letter-spacing: 0.16em;
		text-transform: uppercase;
		color: var(--label);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.hero-value {
		font-weight: 700;
		line-height: 0.92;
		letter-spacing: -0.02em;
		color: var(--fg);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.hero-value.dim {
		color: var(--dim);
	}

	/* Split hero sizes (column width ~820px, height budget 624px). */
	.split .hero-value.sz-xl { font-size: 280px; }
	.split .hero-value.sz-lg { font-size: 205px; }
	.split .hero-value.sz-md { font-size: 155px; }
	.split .hero-value.sz-sm { font-size: 124px; }

	/* Solo hero sizes (full width 1768px, height budget 624px or 904px). */
	.solo .hero-value.sz-xl { font-size: 380px; }
	.solo .hero-value.sz-lg { font-size: 290px; }
	.solo .hero-value.sz-md { font-size: 220px; }
	.solo .hero-value.sz-sm { font-size: 175px; }

	.hero-sub {
		font-size: 52px;
		font-weight: 400;
		line-height: 1.2;
		color: var(--sub);
		display: -webkit-box;
		line-clamp: 2;
		-webkit-line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
	}
	.solo .hero-sub {
		font-size: 64px;
	}

	.focus-head {
		font-weight: 600;
		line-height: 1.08;
		letter-spacing: -0.01em;
		color: var(--fg);
		display: -webkit-box;
		line-clamp: 2;
		-webkit-line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
		overflow-wrap: break-word;
	}
	.focus-head.fz-lg { font-size: 100px; }
	.focus-head.fz-md { font-size: 84px; }
	.focus-head.fz-sm { font-size: 70px; }

	.focus-sub {
		font-size: 46px;
		font-weight: 400;
		line-height: 1.22;
		color: var(--sub);
		display: -webkit-box;
		line-clamp: 2;
		-webkit-line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
	}

	.err {
		font-size: 38px;
		color: var(--err);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	/* ------------------------------------------------ Row 3: Fixed 1-Row Stat Strip */
	.stats-row {
		display: grid;
		grid-template-columns: repeat(var(--cols, 3), minmax(0, 1fr));
		gap: 52px;
		border-top: 3px solid var(--rule);
		padding-top: 24px;
		min-width: 0;
		min-height: 0;
		overflow: hidden;
		align-content: start;
	}

	.stat {
		min-width: 0;
		min-height: 0;
		display: flex;
		flex-direction: column;
		gap: 8px;
		overflow: hidden;
	}

	.stat-label {
		font-size: 34px;
		font-weight: 600;
		line-height: 1.15;
		letter-spacing: 0.14em;
		text-transform: uppercase;
		color: var(--label);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.stat-value {
		font-weight: 600;
		line-height: 1.04;
		min-height: 112px;
		display: flex;
		align-items: center;
		letter-spacing: -0.01em;
		color: var(--fg);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.stat-value.vz-lg { font-size: 108px; }
	.stat-value.vz-md { font-size: 86px; }
	.stat-value.vz-sm { font-size: 70px; }

	.stat-note {
		font-size: 36px;
		font-weight: 400;
		line-height: 1.18;
		color: var(--sub);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	/* ------------------------------------------------ Row 4: Footer */
	.foot {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 40px;
		border-top: 2px solid var(--rule-soft);
		padding-top: 10px;
		min-width: 0;
		overflow: hidden;
	}
	.foot-text {
		font-size: 34px;
		font-weight: 400;
		line-height: 1.1;
		color: var(--sub);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		min-width: 0;
	}
	.brand {
		font-size: 28px;
		font-weight: 500;
		letter-spacing: 0.18em;
		text-transform: uppercase;
		color: var(--dim);
		flex: none;
	}
</style>
