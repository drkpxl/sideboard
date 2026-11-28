<script lang="ts">
	/**
	 * The board: owns the stage, the burn-in wrapper, the crossfade and the screen switch.
	 *
	 * Props: `{ vm: Viewmodel; forced?: string | null }`. `forced` is the `?screen=` test override,
	 * used only when it names a real screen; otherwise `vm.screen` (server-chosen) decides.
	 * `--fit` and `--ui-scale` are set on `.board`, so the stage and the emergency layer share them.
	 * Layers: inside `.stage`, the screen (one, or two while fading) and the stale note. After the
	 * stage, directly in `.board`, the emergency layer, so it covers the viewport and not only
	 * the stage. One effect hands the emergency and Act now ids to `sound` (alarm and chime).
	 */
	import { onDestroy, untrack } from 'svelte';
	import type { Screen, Viewmodel } from '#lib/types.ts';
	import { clock, dataOldText } from '#lib/client/clock.svelte.ts';
	import { stage } from '#lib/client/stage.svelte.ts';
	import { getBoard } from '#lib/client/board.svelte.ts';
	import MorningScreen from '#lib/components/screens/MorningScreen.svelte';
	import EveningScreen from '#lib/components/screens/EveningScreen.svelte';
	import NightScreen from '#lib/components/screens/NightScreen.svelte';
	import AmbientScreen from '#lib/components/ambient/AmbientScreen.svelte';
	import EmergencyScreen from '#lib/components/tiers/EmergencyScreen.svelte';
	import { sound } from '#lib/client/sound.svelte.ts';

	let { vm, forced = null }: { vm: Viewmodel; forced?: string | null } = $props();

	const SCREENS: readonly Screen[] = ['morning', 'evening', 'night', 'ambient'];
	const target: Screen = $derived(
		SCREENS.find((s) => s === forced) ?? vm.screen
	);

	// Crossfade: the incoming layer fades in over the outgoing one, which is dropped
	// after the fade. Nothing is mounted twice when settled.
	let shown = $state<Screen>(untrack(() => target));
	let leaving = $state<Screen | null>(null);
	let fading = $state(false);
	let fadeTimer: ReturnType<typeof setTimeout> | null = null;

	$effect(() => {
		const next = target;
		untrack(() => {
			if (next === shown) return;
			leaving = shown;
			shown = next;
			fading = true;
			if (fadeTimer !== null) clearTimeout(fadeTimer);
			fadeTimer = setTimeout(() => {
				leaving = null;
				fading = false;
				fadeTimer = null;
			}, 1000);
		});
	});
	onDestroy(() => {
		if (fadeTimer !== null) clearTimeout(fadeTimer);
	});

	// Stale note: the last stream frame is more than 15 minutes old. Re-checked on the clock tick.
	const board = getBoard();
	const staleText = $derived.by(() => {
		clock.tick;
		const at = board.lastDataAt;
		if (at === null || clock.nowMs === null) return '';
		const age = clock.nowMs - at;
		return age > 15 * 60_000 ? dataOldText(vm, age) : '';
	});

	// Sound: the ids as strings, so the effect runs when the ids change and not on every frame.
	const emergencyKey = $derived(JSON.stringify(vm.tiers.emergency.map((i) => i.id)));
	const actNowKey = $derived(JSON.stringify(vm.tiers.actNow.map((i) => i.id)));
	$effect(() => {
		sound.update(JSON.parse(emergencyKey) as string[], JSON.parse(actNowKey) as string[]);
	});
	$effect(() => () => sound.destroy());
</script>

{#snippet view(s: Screen)}
	{#if s === 'morning'}
		<MorningScreen {vm} />
	{:else if s === 'evening'}
		<EveningScreen {vm} />
	{:else if s === 'night'}
		<NightScreen {vm} />
	{:else}
		<AmbientScreen {vm} />
	{/if}
{/snippet}

<div
	class="board"
	class:night={shown === 'night'}
	style:--fit={stage.fit}
	style:--ui-scale={vm.layout.uiScale}
>
	<div class="stage">
		<div class="burn">
			{#if leaving !== null}
				<div class="layer">{@render view(leaving)}</div>
			{/if}
			{#key shown}
				<div class="layer" class:in={fading}>{@render view(shown)}</div>
			{/key}
		</div>
		{#if staleText}<div class="stale">{staleText}</div>{/if}
	</div>
	{#if vm.tiers.emergency.length > 0}<EmergencyScreen {vm} />{/if}
</div>
