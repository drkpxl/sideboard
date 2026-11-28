<script lang="ts">
	/**
	 * Act now hero (D9). Props: `{ vm: Viewmodel }`. Paints `vm.layout.actNow` as the server sent it:
	 * one `.line` per entry of `lines`, then the `more` line when it is not null.
	 *
	 * The root (`[data-tier="act-now"]`) fills its slot, which every screen gives a definite box, and
	 * is a size container, so the type is sized from the slot itself with `cqw` and `cqh`. The server
	 * sends two exact numbers, painted as custom properties: `--n` (painted rows, the more line
	 * included) and `--ch` (characters in the longest line). A preferred size `--p` in design pixels
	 * comes from the rows class. For each way a row may wrap (1, 2 or 3 lines) `--c1` to `--c3` is the
	 * largest size at which `--n` rows of that many lines fit the slot height and `--ch` characters
	 * fit those lines across the slot width. The font is the smallest of: `--p * --ui-scale`, a width
	 * cap for one long word, and the best of the three wrap sizes. A wide, short slot (night) gets
	 * one-line rows and a tall one (evening) gets wrapped rows, from the same rule.
	 * Nothing is measured in script: the numbers come from the server and CSS does the sums.
	 */
	import type { Viewmodel } from '#lib/types.ts';

	let { vm }: { vm: Viewmodel } = $props();
	const paint = $derived(vm.layout.actNow);
</script>

<div class="act-now {paint.classes}" data-tier="act-now" style:--n={paint.rows} style:--ch={paint.longest}>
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
		container-type: size;
		/* The fill is an image, not a `background-color`, on purpose. The whole stage is one composited
		   layer (the burn-in animation makes it one). Chromium gives such a layer a background colour
		   taken from the solid colour fills in it that cover about half of it or more. The ambient hero
		   covers 59 percent of the stage, so its rust became the layer's colour and the compositor
		   painted it one device pixel past the stage's right edge (and along the top edge when the
		   stage is letterboxed): a rust line in the margin at 1280 by 657 and 1280 by 720. An image
		   fill is not a candidate, so the layer keeps the ground colour. */
		background-image: linear-gradient(var(--alert), var(--alert));
		color: var(--alert-text);
		border-radius: var(--radius);
		overflow: hidden;
		font-family: 'Jost', sans-serif;
		--n: 1;
		--ch: 30;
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
		/* Height: n rows of k lines at line height 1.1, a gap of 0.3em between rows and 0.15em for the
		   more line's margin, inside 92% of the slot (the padding takes 4% top and bottom).
		   Width: ch characters at 0.52em each over 93% of the slot, k lines splitting the text with
		   about 3 characters lost to word breaks on each extra line. */
		--c1: min(
			calc(92cqh / (var(--n) * 1.1 + (var(--n) - 1) * 0.3 + 0.15)),
			calc(93cqw / (0.52 * var(--ch)))
		);
		--c2: min(
			calc(92cqh / (var(--n) * 2.2 + (var(--n) - 1) * 0.3 + 0.15)),
			calc(93cqw / (0.52 * (var(--ch) / 2 + 3)))
		);
		--c3: min(
			calc(92cqh / (var(--n) * 3.3 + (var(--n) - 1) * 0.3 + 0.15)),
			calc(93cqw / (0.52 * (var(--ch) / 3 + 6)))
		);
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
		--p: 150px;
	}
	.rows-2 {
		--p: 120px;
	}
	.rows-3 {
		--p: 112px;
	}
	.rows-4 {
		--p: 100px;
	}
	.rows-5 {
		--p: 76px;
	}
	.rows-6 {
		--p: 76px;
	}
	.rows-7 {
		--p: 76px;
	}
	.rows-8 {
		--p: 76px;
	}
</style>
