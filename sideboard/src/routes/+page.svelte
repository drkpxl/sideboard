<script lang="ts">
	import { page } from '$app/state';
	import type { DemoOverlay, Viewmodel } from '#lib/types.ts';
	import { getBoard } from '#lib/client/board.svelte.ts';
	import Board from '#lib/components/Board.svelte';

	// `data.vm` is the server-rendered viewmodel; `board.vm` is the newer of it and the last stream frame.
	// `data.demo` is set by the server for ?emergency=demo, ?actnow=demo and ?alert=demo.
	let { data }: { data: { vm: Viewmodel; demo?: DemoOverlay | null } } = $props();
	const board = getBoard();

	// The demo is laid over the live viewmodel, and only the tier the URL asked for: the other stays live,
	// so a demo URL never hides a real emergency. Stream updates keep flowing underneath.
	const vm = $derived.by((): Viewmodel => {
		const live = board.vm;
		const demo = data.demo ?? null;
		if (demo === null) return live;
		return {
			...live,
			tiers: {
				emergency: demo.emergency?.items ?? live.tiers.emergency,
				actNow: demo.actNow?.items ?? live.tiers.actNow
			},
			layout: {
				...live.layout,
				emergency: demo.emergency?.paint ?? live.layout.emergency,
				actNow: demo.actNow?.paint ?? live.layout.actNow
			}
		};
	});
</script>

<Board {vm} forced={page.url.searchParams.get('screen')} />
