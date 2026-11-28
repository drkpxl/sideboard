<script lang="ts">
	/** The walnut strip across the top. `parts` are ready strings, shown with a dot between them, as in 1.x. */
	let { left, parts }: { left: string; parts: string[] } = $props();
</script>

<div class="rail">
	<div class="left">{left}</div>
	<div class="right">{#each parts as part, i (i)}{#if i > 0}{' \u00a0·\u00a0 '}{/if}{part}{/each}</div>
</div>
