<script lang="ts">
	import type { Bird } from '#lib/types.ts';

	/**
	 * The latest bird. `small` (morning footer): text then photo. `evening`: photo then text.
	 * `night`: label, photo, text, stacked. The photo is not shown if its URL fails to load; a new URL tries again.
	 */
	let {
		bird,
		label,
		variant,
		compact = false
	}: { bird: Bird; label: string; variant: 'small' | 'evening' | 'night'; compact?: boolean } = $props();

	// The URL that failed to load. The image is not rendered for it, and a new URL tries again.
	let failed = $state<string | null>(null);

	// Design pixels; the CSS gives the photo the same size. `compact` (night, Act now up) is the small row.
	const size = $derived(
		variant === 'small' ? 74 : variant === 'evening' ? 128 : compact ? 130 : 260
	);
</script>

{#snippet photo()}
	{#if bird.image && bird.image !== failed}
		<img
			class="bird-img"
			src={bird.image}
			alt=""
			width={size}
			height={size}
			decoding="async"
			onerror={() => (failed = bird.image)}
		/>
	{/if}
{/snippet}

{#snippet meta()}
	<div class="bird-name">{bird.name}</div>
	<div class="bird-meta">{bird.when}{#if bird.source}{' · '}{bird.source}{/if}</div>
{/snippet}

{#if variant === 'night'}
	<div class="bird night" class:compact>
		<div class="bird-label">{label}</div>
		{@render photo()}
		<div class="bird-text">{@render meta()}</div>
	</div>
{:else}
	<div class="bird {variant}">
		<div class="bird-text">
			<div class="bird-label">{label}</div>
			{@render meta()}
		</div>
		{@render photo()}
	</div>
{/if}
