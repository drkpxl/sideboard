<script lang="ts">
	import type { AgendaItem } from '#lib/types.ts';

	/** Agenda rows with an empty-state row. `empty` is the already localised empty text. */
	let { rows, allDay, empty }: { rows: AgendaItem[]; allDay: string; empty: string } = $props();
</script>

<div class="rows">
	{#each rows as r, i (i)}
		<div class="agenda-row">
			{#if r.time === 'all day'}
				<div class="t num allday">{allDay}</div>
			{:else}
				<div class="t num">{r.time}</div>
			{/if}
			<div class="n">{r.name}</div>
		</div>
	{:else}
		<div class="agenda-row"><div class="n dim">{empty}</div></div>
	{/each}
</div>
