<script lang="ts">
	/** Hourly bars. `values` are server-computed percent heights, the last one is "now". */
	let { values, water = false }: { values: number[]; water?: boolean } = $props();
</script>

<div class="bars" class:water>
	{#each values as pct, i (i)}
		<div class="b" class:now={i === values.length - 1} style:height="{pct}%"></div>
	{/each}
</div>
