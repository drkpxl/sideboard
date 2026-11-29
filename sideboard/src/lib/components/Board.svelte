<script lang="ts">
	/**
	 * The board: owns the stage, the burn-in wrapper, the crossfade and the screen switch.
	 *
	 * Props: `{ vm: Viewmodel; forced?: string | null }`. `forced` is the `?screen=` test override,
	 * used only when it names a real screen; otherwise `vm.screen` (server-chosen) decides.
	 * `--fit`, `--x`, `--y` and `--ui-scale` are set on `.board`, so the stage and the emergency layer share them.
	 * Layers: inside `.stage`, the screen (one, or two while fading). After the stage, directly in
	 * `.board`, the emergency layer, so it covers the viewport and not only the stage. One effect
	 * hands the emergency and Act now ids to `sound` (alarm and chime).
	 *
	 * Offline (D16): when the client clock is running and the last stream frame is more than 90
	 * seconds old on the monotonic clock (`performance.now()`), the screens get the viewmodel with `layout.actNow` swapped for `layout.offline`,
	 * so the offline line paints in the Act now card of whichever screen is showing, and the board gets
	 * the class `is-offline`, which dims the body under the card to 42 percent because its values are
	 * stale. Re-evaluated on the clock tick and when a frame arrives. Never offline on the server or
	 * before mount. The offline line's id joins the Act now ids given to `sound`, which chimes once per outage.
	 */
	import { onDestroy, untrack } from 'svelte';
	import type { Screen, Viewmodel } from '#lib/types.ts';
	import { clock } from '#lib/client/clock.svelte.ts';
	import { stage } from '#lib/client/stage.svelte.ts';
	import { getBoard, OFFLINE_AFTER_MS } from '#lib/client/board.svelte.ts';
	import MorningScreen from '#lib/components/screens/MorningScreen.svelte';
	import EveningScreen from '#lib/components/screens/EveningScreen.svelte';
	import NightScreen from '#lib/components/screens/NightScreen.svelte';
	import AmbientScreen from '#lib/components/ambient/AmbientScreen.svelte';
	import EmergencyScreen from '#lib/components/tiers/EmergencyScreen.svelte';
	import { sound } from '#lib/client/sound.svelte.ts';

	let { vm: live, forced = null }: { vm: Viewmodel; forced?: string | null } = $props();

	// Offline: no frame for 90 seconds. Re-checked on the clock tick and on every frame.
	const board = getBoard();
	const offline = $derived.by(() => {
		clock.tick;
		// Monotonic time: a wall clock that steps (a tablet that boots stale, then syncs) is not silence.
		const now = clock.monoMs;
		const at = board.lastDataMono;
		return now !== null && at !== null && now - at > OFFLINE_AFTER_MS;
	});
	const vm = $derived<Viewmodel>(
		offline ? { ...live, layout: { ...live.layout, actNow: live.layout.offline } } : live
	);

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

	// Sound: the ids as strings, so the effect runs when the ids change and not on every frame.
	const emergencyKey = $derived(JSON.stringify(live.tiers.emergency.map((i) => i.id)));
	const actNowKey = $derived(
		JSON.stringify([
			...live.tiers.actNow.map((i) => i.id),
			...(offline ? live.layout.offline.lines.map((l) => l.id) : [])
		])
	);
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
	class:is-offline={offline}
	style:--fit={stage.fit}
	style:--x={stage.x === null ? null : `${stage.x}px`}
	style:--y={stage.y === null ? null : `${stage.y}px`}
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
	</div>
	{#if vm.tiers.emergency.length > 0}<EmergencyScreen {vm} />{/if}
</div>
