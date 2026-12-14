<script lang="ts">
	// SPDX-FileCopyrightText: 2026 ave
	// SPDX-License-Identifier: MIT OR EUPL-1.2

	/**
	 * The ranges a parser could not name, collapsed under one summary line.
	 * Shows nothing at all where the list is empty.
	 */
	import { rangeLabel, type UnidentifiedField } from '../tickets/unidentified.ts';

	let { fields }: { fields: readonly UnidentifiedField[] } = $props();

	const showValue = (f: UnidentifiedField) =>
		f.value !== null && (f.unit !== 'bit' || f.end - f.start > 1);
</script>

{#if fields.length}
	<details class="raw">
		<summary>Unidentified fields ({fields.length} {fields.length === 1 ? 'range' : 'ranges'})</summary>
		<dl class="unidentified">
			{#each fields as f (`${f.unit}:${f.start}`)}
				<dt>{rangeLabel(f)}</dt>
				<dd>
					<code class="content">{f.raw === '' ? '(empty)' : f.raw}</code>
					{#if showValue(f)}<span class="value">= {f.value}</span>{/if}
					<span class="hint">{f.hint}</span>
				</dd>
			{/each}
		</dl>
	</details>
{/if}

<style>
	.raw {
		margin-top: 0.7rem;
	}
	summary {
		cursor: pointer;
		font-size: 0.78rem;
		color: var(--ink-soft);
	}
	.unidentified {
		margin: 0.5rem 0 0;
		display: grid;
		grid-template-columns: max-content 1fr;
		gap: 0.35rem 0.8rem;
		font-size: 0.8rem;
	}
	dt {
		color: var(--ink-soft);
		white-space: nowrap;
	}
	dd {
		margin: 0;
		display: flex;
		flex-direction: column;
		gap: 0.1rem;
		min-width: 0;
	}
	.content {
		overflow-wrap: anywhere;
		white-space: pre-wrap;
	}
	.value,
	.hint {
		color: var(--ink-soft);
	}
</style>
