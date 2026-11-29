<script lang="ts">
	/**
	 * Night screen: the same cabinet with the lamp down. Props: `{ vm: Viewmodel }`.
	 * No top rail. One door with the temperatures line and the clock, one long drawer with the condition,
	 * the doors line and the first event tomorrow. The Act now card, when there is one, is the first
	 * thing on the screen, unlit; the body is a size container and the stylesheet steps the clock down
	 * beside the temperatures. An open door gets the enamel dot. Nothing is measured in script.
	 */
	import type { Viewmodel } from '#lib/types.ts';
	import { clockText } from '#lib/client/clock.svelte.ts';
	import ActNowCard from '#lib/components/tiers/ActNowCard.svelte';

	let { vm }: { vm: Viewmodel } = $props();

	const n = $derived(vm.night);
	const paint = $derived(vm.layout.night);
	const acting = $derived(vm.layout.actNow.lines.length > 0);
</script>

<div class="pg {vm.layout.classes}" data-screen="night">
	{#if acting}<ActNowCard {vm} />{/if}
	<main class="body">
		<div class="g nig">
			<section class="pn door">
				<div class="temps">{paint.tempsLine}</div>
				<div class="clock">{clockText(vm, false)}</div>
			</section>
			<section class="pn strip">
				{#if paint.condition}<div class="c">{paint.condition}</div>{/if}
				{#if n.closure}
					<div class="c" class:open={n.closure.open}>
						{#if n.closure.open}<i class="pin"></i>{/if}{n.closure.text}
					</div>
				{/if}
				{#if n.firstUp}<div class="c caps">{n.firstUp}</div>{/if}
			</section>
		</div>
	</main>
</div>
