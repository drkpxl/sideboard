<script lang="ts">
	import { page } from '$app/state';
	import type { Viewmodel } from '#lib/types.ts';
	import { getBoard } from '#lib/client/board.svelte.ts';
	import Board from '#lib/components/Board.svelte';

	let { data }: { data: { vm: Viewmodel; noStream: boolean } } = $props();
	const board = getBoard();
</script>

<Board vm={board.vm} forced={page.url.searchParams.get('screen')} />
