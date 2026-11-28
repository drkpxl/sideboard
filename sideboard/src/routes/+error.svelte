<script lang="ts">
	import { page } from '$app/state';
	import { getBoard } from '#lib/client/board.svelte.ts';
	import Board from '#lib/components/Board.svelte';

	// The root layout provides the store. When even the layout failed, there is no viewmodel:
	// show the status and the message in plain large type instead of an empty body.
	const board = getBoard() ?? null;
</script>

{#if board !== null}
	<Board vm={board.vm} forced={page.url.searchParams.get('screen')} />
{:else}
	<div class="fail" role="alert">
		<div class="status">{page.status}</div>
		<div class="message">{page.error?.message ?? ''}</div>
	</div>
{/if}

<style>
	.fail {
		position: fixed;
		inset: 0;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 3vh;
		padding: 4vh 6vw;
		background: #faf7f0;
		color: #2b2723;
		font-family: 'Jost', sans-serif;
		text-align: center;
	}
	.status {
		font-size: 24vh;
		line-height: 1;
	}
	.message {
		font-size: 6vh;
		line-height: 1.2;
		overflow-wrap: anywhere;
	}
</style>
