<script lang="ts">
	/**
	 * Act now hero (D9). Props: `{ vm: Viewmodel }`. Paints `vm.layout.actNow` as the server sent it:
	 * one `.line` per entry of `lines`, then the `more` line when it is not null.
	 *
	 * The root (`[data-tier="act-now"]`) fills its slot and is a size container, so the type is
	 * sized from the slot itself with `cqw` and `cqh`. The server's class gives `--n` (rows), `--ch`
	 * (the longest text it allows: 30, 46 or 90 characters) and a preferred size `--p` in design
	 * pixels. For each way a row may wrap (1, 2 or 3 lines) `--c1` to `--c3` is the largest size at
	 * which `--n` rows of that many lines fit the slot height and `--ch` characters fit those lines
	 * across the slot width. The font is the smallest of: `--p * --ui-scale`, a width cap for one
	 * long word, and the best of the three wrap sizes. A wide, short slot (night) therefore gets
	 * one-line rows and a tall one (evening) gets wrapped rows, from the same rule.
	 */
	import type { Viewmodel } from '#lib/types.ts';

	let { vm }: { vm: Viewmodel } = $props();
	const paint = $derived(vm.layout.actNow);
</script>

<div class="act-now {paint.classes}" data-tier="act-now">
	<div class="inner">
		{#each paint.lines as line (line.id)}
			<div class="line">{line.text}</div>
		{/each}
		{#if paint.more !== null}
			<div class="line more">{paint.more}</div>
		{/if}
	</div>
</div>

<style>
	.act-now {
		flex: 1;
		min-height: 0;
		min-width: 0;
		/* In a slot that has no height of its own (the night hero) this ratio gives it one. */
		aspect-ratio: 4 / 1;
		container-type: size;
		background: var(--alert);
		color: var(--alert-text);
		border-radius: var(--radius);
		overflow: hidden;
		font-family: 'Jost', sans-serif;
		--n: 1;
		--p: 80px;
	}
	.inner {
		width: 100%;
		height: 100%;
		padding: 4cqh 3.5cqw;
		display: flex;
		flex-direction: column;
		justify-content: center;
		gap: 0.3em;
		--ch: 30;
		/* Height: n rows of k lines at 1.1 line height plus the gaps fill 88% of the slot.
		   Width: ch characters, 0.5 em each for one line and a little wider for more (wrap waste). */
		--c1: min(calc(88cqh / (var(--n) * 1.4)), calc(180cqw / var(--ch)));
		--c2: min(calc(88cqh / (var(--n) * 2.5)), calc(330cqw / var(--ch)));
		--c3: min(calc(88cqh / (var(--n) * 3.6)), calc(440cqw / var(--ch)));
		font-size: min(calc(var(--p) * var(--ui-scale, 1)), 11cqw, max(var(--c1), var(--c2), var(--c3)));
		line-height: 1.1;
		font-weight: 500;
	}
	.line {
		min-width: 0;
		text-wrap: balance;
		overflow-wrap: anywhere;
	}
	.line.more {
		font-size: 0.6em;
		font-weight: 400;
		opacity: 0.8;
		margin-top: 0.15em;
	}

	.rows-1 {
		--n: 1;
		--p: 150px;
	}
	.rows-2 {
		--n: 2;
		--p: 120px;
	}
	.rows-3 {
		--n: 3;
		--p: 100px;
	}
	.rows-4 {
		--n: 4;
		--p: 88px;
	}
	.rows-5 {
		--n: 5;
		--p: 76px;
	}
	.rows-6 {
		--n: 6;
		--p: 76px;
	}
	.rows-7 {
		--n: 7;
		--p: 76px;
	}
	.rows-8 {
		--n: 8;
		--p: 76px;
	}
	.long .inner {
		--ch: 46;
	}
	.xlong .inner {
		--ch: 90;
	}
</style>
