<script lang="ts">
	/**
	 * The top rail of the cabinet. `left` is the date line, `clock` the ready clock face, `parts` the
	 * ready strings after it (sunrise and sunset, or the two temperatures). Nothing is formatted here.
	 */
	let { left, clock, parts }: { left: string; clock: string; parts: string[] } = $props();
</script>

<header class="head">
	<span class="date">{left}</span>
	<span class="parts"><b>{clock}</b>{#each parts as part, i (i)}<i>{part}</i>{/each}</span>
</header>
