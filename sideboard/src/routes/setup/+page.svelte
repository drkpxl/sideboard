<script lang="ts">
	/**
	 * /setup: pick the Home Assistant entities the board uses and copy the finished options as
	 * YAML. A tool page, read-only: it writes nothing. Everything (every string, state, mark and
	 * the YAML) is painted by the server, so the page reads fine with no JavaScript. The browser
	 * adds two things: the YAML follows the form as you change it, and the Copy button. Both use
	 * the form's own events (no timers, no listeners of its own to clean up).
	 */
	import { onMount } from 'svelte';
	import type { SetupModel } from '#lib/server/setup.ts';
	import { optionsFromPairs, optionsToYaml } from './yaml.ts';

	let { data }: { data: { model: SetupModel; langOverride: string | null } } = $props();

	const model = $derived(data.model);
	const t = $derived(model.t);

	let form: HTMLFormElement | undefined = $state();
	let pre: HTMLPreElement | undefined = $state();
	let ready = $state(false);
	let typed = $state<string | null>(null);
	let copyMsg = $state('');

	/** The YAML the server painted, until the form changes. */
	const yaml = $derived(typed ?? model.yaml);

	function refresh(): void {
		if (!form) return;
		typed = optionsToYaml(optionsFromPairs(new FormData(form), model.base));
		copyMsg = '';
	}

	async function copy(): Promise<void> {
		try {
			// Only a secure context (https or localhost) has the async clipboard.
			await navigator.clipboard.writeText(yaml);
			copyMsg = t.copied;
			return;
		} catch {
			// fall through to the selection copy, which works on plain http
		}
		try {
			const sel = window.getSelection();
			if (pre && sel) {
				const range = document.createRange();
				range.selectNodeContents(pre);
				sel.removeAllRanges();
				sel.addRange(range);
				copyMsg = document.execCommand('copy') ? t.copied : t.copyFailed;
				return;
			}
		} catch {
			// handled below
		}
		copyMsg = t.copyFailed;
	}

	onMount(() => {
		ready = true;
		// A browser may restore form fields on reload: make the YAML agree with them.
		refresh();
	});
</script>

<svelte:head>
	<title>{t.title}</title>
</svelte:head>

<main class="setup" lang={model.lang}>
	<h1>{t.title}</h1>
	<p>{t.intro}</p>
	<p class="notice" data-setup="read-only">{t.readOnly}</p>
	<p class="notice" data-setup="exposure">{t.exposure}</p>

	{#if model.note === 'waiting'}
		<p class="notice warn" role="status" data-setup="waiting">{t.statesWaiting}</p>
	{:else if model.note === 'offline'}
		<p class="notice warn" role="status" data-setup="offline">{t.statesOffline}</p>
	{/if}

	{#if model.note !== 'waiting'}
		<p class="summary" class:bad={model.problems > 0} data-setup="summary">
			{#if model.problems > 0}
				<span aria-hidden="true">&#9888;</span>
				{t.problemsTitle.replace('{n}', String(model.problems))}
			{:else}
				{t.noProblems}
			{/if}
		</p>
	{/if}

	<form
		method="get"
		action="/setup"
		bind:this={form}
		oninput={refresh}
		onchange={refresh}
		onsubmit={(e) => {
			// With JavaScript the YAML is already current: nothing to reload.
			if (ready) e.preventDefault();
		}}
	>
		<input type="hidden" name="f" value="1" />
		{#if data.langOverride}<input type="hidden" name="lang" value={data.langOverride} />{/if}

		{#each model.groups as group (group.id)}
			<section class="group" data-group={group.id}>
				<h2>{group.title}</h2>
				{#each group.rows as row (row.key)}
					<div class="row" class:bad={row.now.some((n) => n.problem !== null)} data-option={row.key}>
						{#if row.multi}
							<fieldset>
								<legend>{row.name}</legend>
								<p class="help">{row.help}</p>
								<p class="now">
									<span class="nowlabel">{t.nowLabel}:</span>
									{#each row.now as item (item.id)}
										<span class="item" data-problem={item.problem}>
											{#if item.problem}
												<strong class="mark"><span aria-hidden="true">&#9888;</span> {t.problem}: {item.problemText}</strong>
												{item.name === item.id ? item.id : `${item.name} (${item.id})`}
											{:else}
												{item.name === item.id ? item.id : `${item.name} (${item.id})`}: {item.state}
											{/if}
										</span>
									{:else}
										<span class="item">{t.notSet}</span>
									{/each}
								</p>
								{#if row.choices.length === 0}
									<p class="help">{t.noCandidates}</p>
								{:else}
									<ul class="choices">
										{#each row.choices as c (c.id)}
											<li data-problem={c.problem}>
												<label class="check">
													<input type="checkbox" name={row.key} value={c.id} checked={c.selected} />
													<span>{c.label}</span>
												</label>
												{#if c.place !== null}
													<label class="place">
														<span>{t.placeLabel}</span>
														<input type="text" name={`place:${c.id}`} value={c.place} autocomplete="off" />
													</label>
												{/if}
											</li>
										{/each}
									</ul>
								{/if}
								<label class="other">
									<span>{t.otherLabel}</span>
									<input
										type="text"
										name={`${row.key}__other`}
										placeholder="domain.object_id"
										pattern={'([a-z0-9_]+\\.[a-z0-9_]+[\\s,;]*)*'}
										autocomplete="off"
										autocapitalize="none"
										spellcheck="false"
									/>
								</label>
								<p class="hint">{t.otherHint}</p>
							</fieldset>
						{:else}
							<h3><label for={`f-${row.key}`}>{row.name}</label></h3>
							<p class="help">{row.help}</p>
							<p class="now">
								<span class="nowlabel">{t.nowLabel}:</span>
								{#each row.now as item (item.id)}
									<span class="item" data-problem={item.problem}>
										{#if item.problem}
											<strong class="mark"><span aria-hidden="true">&#9888;</span> {t.problem}: {item.problemText}</strong>
											{item.name === item.id ? item.id : `${item.name} (${item.id})`}
										{:else}
											{item.name === item.id ? item.id : `${item.name} (${item.id})`}: {item.state}
										{/if}
									</span>
								{:else}
									<span class="item">{t.notSet}</span>
								{/each}
							</p>
							<select id={`f-${row.key}`} name={row.key}>
								{#if row.noneLabel !== null}<option value="">{row.noneLabel}</option>{/if}
								{#each row.choices as c (c.id)}
									<option value={c.id} selected={c.selected} data-problem={c.problem}>{c.label}</option>
								{/each}
							</select>
							<label class="other">
								<span>{t.otherLabel}</span>
								<input
									type="text"
									name={`${row.key}__other`}
									placeholder="domain.object_id"
									pattern="[a-z0-9_]+\.[a-z0-9_]+"
									autocomplete="off"
									autocapitalize="none"
									spellcheck="false"
								/>
							</label>
						{/if}
					</div>
				{/each}
			</section>
		{/each}

		<section class="group" data-group="settings">
			<h2>{t.settingsHeading}</h2>
			{#each model.settings as s (s.key)}
				<div class="row" data-option={s.key}>
					{#if s.kind === 'bool'}
						<h3><label for={`f-${s.key}`}>{s.name}</label></h3>
						<p class="help">{s.help}</p>
						<label class="check">
							<input type="checkbox" id={`f-${s.key}`} name={s.key} checked={s.checked} />
							<span>{t.on}</span>
						</label>
					{:else if s.kind === 'select'}
						<h3><label for={`f-${s.key}`}>{s.name}</label></h3>
						<p class="help">{s.help}</p>
						<select id={`f-${s.key}`} name={s.key}>
							{#each s.choices as c (c.value)}
								<option value={c.value} selected={c.value === s.value}>{c.label}</option>
							{/each}
						</select>
					{:else}
						<h3><label for={`f-${s.key}`}>{s.name}</label></h3>
						<p class="help">
							{s.help}
							{#if s.range}{s.range}{/if}
							{#if s.blankHint}{s.blankHint}{/if}
						</p>
						{#if s.inputType === 'number'}
							<input
								type="number"
								id={`f-${s.key}`}
								name={s.key}
								value={s.value}
								min={s.min ?? undefined}
								max={s.max ?? undefined}
								step={s.step}
								inputmode="decimal"
							/>
						{:else if s.inputType === 'time'}
							<input type="time" id={`f-${s.key}`} name={s.key} value={s.value} />
						{:else}
							<input
								type="text"
								id={`f-${s.key}`}
								name={s.key}
								value={s.value}
								pattern={s.kind === 'time' ? '\\d{2}:\\d{2}' : undefined}
								autocomplete="off"
								autocapitalize="none"
								spellcheck="false"
							/>
						{/if}
					{/if}
				</div>
			{/each}
			<p class="notice" data-setup="editor-key">{t.editorKey}</p>
		</section>

		<section class="group yaml" data-group="yaml">
			<h2>{t.yamlHeading}</h2>
			<p>{t.yamlWhere}</p>
			<pre bind:this={pre} aria-label={t.yamlLabel} data-setup="yaml">{yaml}</pre>
			<div class="actions">
				<button type="button" onclick={copy} disabled={!ready} data-setup="copy">{t.copy}</button>
				<span class="copied" role="status" aria-live="polite" data-setup="copied">{copyMsg}</span>
			</div>
			{#if !ready}
				<div class="actions" data-setup="no-js">
					<button type="submit">{t.update}</button>
					<span class="hint">{t.updateHint}</span>
				</div>
			{/if}
		</section>
	</form>
</main>

<style>
	/* Plain on purpose: the page will be restyled with the rest of the product. The board's own
	   stylesheet pins the document to the viewport, so this page scrolls inside its own box. */
	.setup {
		position: fixed;
		inset: 0;
		overflow-x: hidden;
		overflow-y: auto;
		box-sizing: border-box;
		padding: 16px;
		background: #fff;
		color: #1b1b1b;
		font: 16px/1.45 system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
		-webkit-user-select: text;
		user-select: text;
	}
	.setup > :global(*) {
		max-width: 56rem;
		margin-left: auto;
		margin-right: auto;
	}
	h1 {
		font-size: 1.6rem;
		line-height: 1.2;
		margin-bottom: 0.5rem;
	}
	h2 {
		font-size: 1.25rem;
		margin: 1.75rem 0 0.5rem;
		padding-bottom: 0.25rem;
		border-bottom: 2px solid #1b1b1b;
	}
	h3,
	legend {
		font-size: 1rem;
		font-weight: 700;
	}
	p {
		margin: 0.35rem 0;
	}
	.notice {
		padding: 0.5rem 0.75rem;
		border: 1px solid #777;
		border-radius: 4px;
	}
	.warn,
	.summary.bad {
		border: 2px solid #8a1c00;
	}
	.summary {
		font-weight: 700;
	}
	.row {
		margin: 0.75rem 0;
		padding: 0.6rem 0.75rem;
		border: 1px solid #bbb;
		border-left-width: 6px;
		border-radius: 4px;
	}
	.row.bad {
		border-color: #8a1c00;
		border-style: solid;
	}
	fieldset {
		border: 0;
		min-width: 0;
	}
	.help,
	.hint {
		color: #444;
		font-size: 0.92rem;
	}
	.item {
		display: inline-block;
		margin-right: 0.75rem;
		overflow-wrap: anywhere;
	}
	fieldset .item {
		display: block;
		margin-right: 0;
	}
	.nowlabel {
		font-weight: 700;
	}
	.mark {
		display: inline-block;
		padding: 0 0.4rem;
		border: 2px solid #8a1c00;
		border-radius: 4px;
		color: #8a1c00;
		background: #fff;
	}
	select,
	input[type='text'],
	input[type='number'],
	input[type='time'] {
		box-sizing: border-box;
		width: 100%;
		max-width: 100%;
		min-height: 2.4rem;
		margin-top: 0.25rem;
		padding: 0.3rem 0.5rem;
		font: inherit;
	}
	input[type='number'],
	input[type='time'] {
		max-width: 14rem;
	}
	.other,
	.place {
		display: block;
		margin-top: 0.5rem;
		font-size: 0.92rem;
	}
	.choices {
		list-style: none;
		margin: 0.5rem 0;
		padding: 0;
	}
	.choices li {
		margin: 0.4rem 0;
		padding-bottom: 0.4rem;
		border-bottom: 1px dotted #bbb;
	}
	.check {
		display: flex;
		gap: 0.5rem;
		align-items: flex-start;
		overflow-wrap: anywhere;
	}
	.check input {
		flex: none;
		width: 1.2rem;
		height: 1.2rem;
		margin-top: 0.2rem;
	}
	.place input {
		max-width: 16rem;
		min-height: 2rem;
	}
	pre {
		box-sizing: border-box;
		margin: 0.5rem 0;
		padding: 0.75rem;
		background: #f1f1f1;
		border: 1px solid #999;
		border-radius: 4px;
		font: 0.9rem/1.4 ui-monospace, 'SF Mono', Menlo, Consolas, monospace;
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}
	.actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.75rem;
		margin: 0.5rem 0;
	}
	button {
		min-height: 2.6rem;
		padding: 0.3rem 1.25rem;
		font: inherit;
		font-weight: 700;
	}
	button:disabled {
		opacity: 0.6;
	}
	.copied {
		font-weight: 700;
	}
</style>
