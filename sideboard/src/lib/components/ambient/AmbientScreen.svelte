<script lang="ts">
	/**
	 * STUB, replaced by row R7. Default daytime screen.
	 *
	 * Props contract: `{ vm: Viewmodel }`. Nothing else. Read `vm.ambient`, `vm.layout.uiScale`
	 * (also exposed as the CSS variable `--ui-scale` on the stage) and `vm.strings`.
	 * Root element: a flex column that fills the stage (`position: absolute; inset: 0`), with its
	 * own background. Plain text only: no audio, no animation.
	 */
	import type { Viewmodel } from '#lib/types.ts';

	let { vm }: { vm: Viewmodel } = $props();

	const a = $derived(vm.ambient);
</script>

<div class="screen ambient-stub">
	<div class="temp">{a.tempOut ?? '—'}{a.tempUnit}</div>
	<div class="support">
		<span>{a.windSpeed ?? '—'} {a.windUnit}</span>
		<span>{a.humidity ?? '—'}%</span>
	</div>
	<div class="next">{a.next?.text ?? ''}</div>
</div>

<style>
	.ambient-stub {
		align-items: center;
		justify-content: center;
		gap: calc(30px * var(--ui-scale, 1));
		font-family: 'Jost', sans-serif;
		color: var(--ink);
		text-align: center;
	}
	.temp {
		font-size: calc(420px * var(--ui-scale, 1));
		line-height: 0.9;
		font-weight: 400;
	}
	.support {
		display: flex;
		gap: calc(80px * var(--ui-scale, 1));
		font-size: calc(80px * var(--ui-scale, 1));
		color: var(--ink-mid);
	}
	.next {
		font-size: calc(56px * var(--ui-scale, 1));
		color: var(--label);
		white-space: nowrap;
		max-width: 1700px;
		overflow: hidden;
		text-overflow: ellipsis;
	}
</style>
