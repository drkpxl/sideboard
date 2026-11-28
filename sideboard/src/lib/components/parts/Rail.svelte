<script lang="ts">
	/** The walnut strip across the top. `parts` are joined by a dot, as in 1.x. */
	let { left, parts }: { left: string; parts: string[] } = $props();
</script>

<div class="rail">
	<div class="left">{left}</div>
	<div class="right">{parts.join(' \u00a0·\u00a0 ')}</div>
</div>
