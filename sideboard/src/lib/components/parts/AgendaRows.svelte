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
		<div class="ag">
			<span class="t" class:allday={r.allDay}>{r.time}</span>
			<span class="n">{r.name}</span>
		</div>
	{:else}
		<div class="ag"><span class="n">{empty}</span></div>
	{/each}
</div>
