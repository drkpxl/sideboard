<script lang="ts">
	import { page } from '$app/state';
	import type { Viewmodel } from '#lib/types.ts';
	import { getBoard } from '#lib/client/board.svelte.ts';
	import Board from '#lib/components/Board.svelte';

	// `data.vm` is the server-rendered viewmodel; `board.vm` is the newer of it and the last stream frame.
	let { data }: { data: { vm: Viewmodel } } = $props();
	const board = getBoard();
</script>

<Board vm={board.vm} forced={page.url.searchParams.get('screen')} />
