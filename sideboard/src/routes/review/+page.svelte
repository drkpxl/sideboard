<script lang="ts">
	/**
	 * /review: what the editor did. A tool page, read only, painted entirely by the server: it
	 * has no script of its own and no timer. Reload to see new runs. Plain styles of its own.
	 */
	import type { ReviewModel } from '#lib/server/editor/review.ts';
	import type { Words } from './words.ts';

	let { data }: { data: { lang: 'en' | 'es'; words: Words; model: ReviewModel } } = $props();
	const w = $derived(data.words);
	const m = $derived(data.model);
</script>

<svelte:head>
	<title>{w.title}</title>
</svelte:head>

<main class="review" lang={data.lang}>
	<h1>{w.title}</h1>
	<p>{w.intro}</p>
	<p class="notice" data-review="read-only">{w.readOnly} {w.household}</p>

	<h2>{w.stateHeading}</h2>
	{#if m.problem}
		<p class="notice warn" role="status" data-review="problem">{m.problem}</p>
	{/if}
	<dl data-review="state">
		{#each m.state as row (row.label)}
			<dt>{row.label}</dt>
			<dd>{row.value}</dd>
		{/each}
	</dl>

	<h2>{w.runsHeading}</h2>
	{#if m.runs.length === 0}
		<p data-review="no-runs">{w.noRuns}</p>
	{/if}
	<ol class="runs" data-review="runs">
		{#each m.runs as run, i (i)}
			<li class="run" class:skipped={run.skipped} class:bad={run.invalid}>
				<p class="head">
					<strong>{run.time}</strong>
					<span>{run.headline}</span>
					<span class="ms">{run.ms}</span>
				</p>
				{#if run.pick}
					<p class="pick" data-review="pick">
						<span class="label">{w.picked}:</span>
						<q>{run.pick.text}</q>
						<span class="meta">({run.pick.kind}, {run.pick.length})</span>
					</p>
				{:else if run.nothing}
					<p class="nothing">{run.nothing}</p>
				{/if}
				{#if run.invalid}
					<p class="error" data-review="error"><strong>{w.invalid}.</strong> {w.errorLabel}: {run.error}</p>
				{:else if run.error}
					<p class="error">{w.errorLabel}: {run.error}</p>
				{/if}
				{#if run.near.length > 0}
					<p class="label">{w.nearHeading}:</p>
					<ul>
						{#each run.near as n, j (j)}
							<li>{n.text} <span class="meta">{w.whyLabel}: {n.why}</span></li>
						{/each}
					</ul>
				{/if}
				{#if run.why}
					<p class="why"><span class="label">{w.whyLabel}:</span> {run.why}</p>
				{/if}
				<details>
					<summary>{w.candidates} ({run.candidates.length})</summary>
					{#if run.candidates.length === 0}
						<p>{w.noCandidates}</p>
					{:else}
						<ul class="cands">
							{#each run.candidates as c (c.id)}
								<li><span class="meta">{c.kind}</span> {c.text}</li>
							{/each}
						</ul>
					{/if}
				</details>
			</li>
		{/each}
	</ol>
</main>

<style>
	/* Plain on purpose: a tool page, like /setup. The board's own stylesheet pins the document to the
	   viewport, so this page scrolls inside its own box. */
	.review {
		position: fixed;
		inset: 0;
		overflow-x: hidden;
		overflow-y: auto;
		box-sizing: border-box;
		padding: 16px;
		background: #fff;
		color: #1b1b1b;
		font: 16px/1.45 system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
		overflow-wrap: anywhere;
		-webkit-user-select: text;
		user-select: text;
	}
	.review > :global(*) {
		max-width: 56rem;
		margin-left: auto;
		margin-right: auto;
	}
	h1 {
		font-size: 1.6rem;
		line-height: 1.2;
		margin-bottom: 0.5rem;
	}
	h2 {
		font-size: 1.25rem;
		margin: 1.5rem 0 0.5rem;
		padding-bottom: 0.25rem;
		border-bottom: 2px solid #1b1b1b;
	}
	p {
		margin: 0.35rem 0;
	}
	.notice {
		padding: 0.5rem 0.75rem;
		border: 1px solid #777;
		border-radius: 4px;
	}
	.warn {
		border: 2px solid #8a1c00;
	}
	dl {
		display: grid;
		grid-template-columns: minmax(0, 11rem) minmax(0, 1fr);
		gap: 0.25rem 1rem;
	}
	dt {
		font-weight: 700;
	}
	dd {
		margin: 0;
	}
	.runs {
		list-style: none;
		padding: 0;
	}
	.run {
		margin: 0.75rem 0;
		padding: 0.5rem 0.75rem;
		border: 1px solid #bbb;
		border-left-width: 6px;
		border-radius: 4px;
	}
	.run.skipped {
		color: #555;
		border-left-color: #bbb;
	}
	.run.bad {
		border-color: #8a1c00;
	}
	.head {
		display: flex;
		flex-wrap: wrap;
		gap: 0.25rem 0.75rem;
		align-items: baseline;
	}
	.ms,
	.meta {
		color: #555;
		font-size: 0.9rem;
	}
	.label {
		font-weight: 700;
	}
	.pick q {
		font-weight: 700;
	}
	.error {
		color: #8a1c00;
	}
	ul {
		margin: 0.25rem 0 0.25rem 1.25rem;
		padding: 0;
	}
	summary {
		cursor: pointer;
		padding: 0.25rem 0;
	}
</style>
