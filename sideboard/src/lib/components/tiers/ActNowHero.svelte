<script lang="ts">
	/**
	 * STUB, replaced by row R8. Takes the hero block of whatever screen is showing.
	 *
	 * Props contract: `{ vm: Viewmodel }`. Nothing else. Up to `vm.maxAlerts` lines from
	 * `vm.tiers.actNow` (keyed by `id`, `item.text` as given) and, when there are more, one
	 * "+N more" line from `vm.strings.moreAlertsTpl` (`{n}` is the count). The screens put it in a
	 * slot (`.hero-slot`, a flex column) so the root should fill it: `flex: 1; min-height: 0`.
	 * The chime is the real version's job.
	 */
	import type { Viewmodel } from '#lib/types.ts';

	let { vm }: { vm: Viewmodel } = $props();

	const shown = $derived(vm.tiers.actNow.slice(0, vm.maxAlerts));
	const more = $derived(vm.tiers.actNow.length - shown.length);
</script>

<div class="act-now-stub">
	{#each shown as item (item.id)}
		<div class="line">{item.text}</div>
	{/each}
	{#if more > 0}
		<div class="line more">{vm.strings.moreAlertsTpl.replace('{n}', String(more))}</div>
	{/if}
</div>

<style>
	.act-now-stub {
		background: var(--alert);
		color: var(--alert-text);
		border-radius: var(--radius);
		padding: calc(30px * var(--ui-scale, 1)) calc(40px * var(--ui-scale, 1));
		display: flex;
		flex-direction: column;
		justify-content: center;
		gap: calc(16px * var(--ui-scale, 1));
		font-family: 'Jost', sans-serif;
		font-size: calc(61px * var(--ui-scale, 1));
		line-height: 1.1;
		min-width: 0;
		overflow: hidden;
	}
	.line {
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.more {
		opacity: 0.72;
		font-size: 0.8em;
	}
</style>
