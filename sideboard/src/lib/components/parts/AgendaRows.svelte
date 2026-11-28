<script lang="ts">
	import type { PaintRow } from '#lib/types.ts';

	/**
	 * Agenda rows with an empty-state row. `rows` are the server's ready `PaintRow`s: the time
	 * is already the clock or the all-day word. `empty` is the already localised empty text.
	 */
	let { rows, empty }: { rows: PaintRow[]; empty: string } = $props();
</script>

<div class="rows">
	{#each rows as r, i (i)}
		<div class="agenda-row">
			{#if r.allDay}
				<div class="t num allday">{r.time}</div>
			{:else}
				<div class="t num">{r.time}</div>
			{/if}
			<div class="n">{r.name}</div>
		</div>
	{:else}
		<div class="agenda-row"><div class="n dim">{empty}</div></div>
	{/each}
</div>
