<script lang="ts">
	// SPDX-FileCopyrightText: 2026 ave
	// SPDX-License-Identifier: MIT OR EUPL-1.2

	import type { LayoutData, LayoutField } from '../../tickets/records/utlay.ts';
	import { fieldLines, type Rct2Moment } from '../../tickets/records/rct2.ts';
	import { describeMonthDay } from '../../tickets/dates.ts';
	import { fmtDate } from '../../tickets/format.ts';
	import { loadIssuerNames, ricsName } from '../../tickets/uic/rics.ts';
	import { table } from '../table.svelte.ts';
	import RouteLine from '../RouteLine.svelte';

	let { data }: { data: LayoutData } = $props();

	const summary = $derived(data.rct2);
	const issuerNames = table(loadIssuerNames, () => !!summary?.carrierRics);

	/** A printed date and time; a date with no year on the ticket is given without one. */
	function moment(m: Rct2Moment | null): string | null {
		if (!m) return null;
		const day = m.date ? fmtDate(m.date) : m.monthDay ? describeMonthDay(m.monthDay) : null;
		return [day, m.time].filter(Boolean).join(' ') || null;
	}

	const validity = $derived.by(() => {
		if (!summary?.validFrom || !summary.validUntil) return null;
		const [from, until] = [fmtDate(summary.validFrom), fmtDate(summary.validUntil)];
		return from === until ? from : `${from} to ${until}`;
	});

	const summaryRows = $derived<[string, string | null][]>(
		summary
			? [
					['Title', summary.title],
					['Traveller', summary.traveller],
					[
						'Carrier',
						summary.carrierRics
							? (ricsName(summary.carrierRics, issuerNames.value) ?? `RICS ${summary.carrierRics}`)
							: null
					],
					['Class', summary.travelClass],
					['Price', summary.price],
					['Valid', validity]
				]
			: []
	);
	const visible = $derived(summaryRows.filter(([, v]) => v));

	/**
	 * Rightmost column a field actually prints into. Declared widths are often
	 * far wider than the text in them, so measuring the text instead is what
	 * keeps the grid from trailing off into empty columns.
	 */
	function contentEnd(f: LayoutField): number {
		const longest = Math.max(0, ...fieldLines(f).map((line) => line.trimEnd().length));
		return f.column + longest;
	}

	// RCT2 layouts address a 72-column grid, but few tickets fill it, so the
	// grid is cut to the last printed column and centred instead.
	const columns = $derived(Math.max(1, ...data.fields.map(contentEnd)));
	const rows = $derived(
		Math.max(...data.fields.map((f) => f.line + Math.max(f.height, fieldLines(f).length)), 18)
	);
</script>

{#if summary && (visible.length || summary.trips.length || summary.details.length)}
	<div class="summary">
		{#each summary.trips as trip, i (i)}
			<div class="trip">
				{#if trip.from || trip.to}<RouteLine from={trip.from} to={trip.to} size="sm" />{/if}
				<dl class="fields">
					{#if moment(trip.departure)}<dt>Departs</dt><dd>{moment(trip.departure)}</dd>{/if}
					{#if moment(trip.arrival)}<dt>Arrives</dt><dd>{moment(trip.arrival)}</dd>{/if}
				</dl>
			</div>
		{/each}
		<dl class="fields">
			{#each visible as [label, value] (label)}
				<dt>{label}</dt>
				<dd>{value}</dd>
			{/each}
			{#if summary.details.length}
				<dt>Details</dt>
				<dd class="details">{summary.details.join('\n')}</dd>
			{/if}
		</dl>
		<p class="note">Read from where RCT2 places each item on the printed ticket.</p>
	</div>
{/if}

<div class="frame">
	<div class="grid" style:--cols={columns} style:--rows={rows}>
		{#each data.fields as f, i (i)}
			<div
				class="field"
				class:bold={f.bold}
				class:italic={f.italic}
				class:small={f.smallFont}
				style:grid-column="{f.column + 1} / span {Math.max(
					Math.min(f.width, columns - f.column),
					1
				)}"
				style:grid-row="{f.line + 1} / span {Math.max(f.height, fieldLines(f).length, 1)}"
			>{fieldLines(f).join('\n')}</div>
		{/each}
	</div>
</div>
<p class="standard">Layout standard: <code>{data.standard}</code></p>

<style>
	.summary {
		display: flex;
		flex-direction: column;
		gap: 0.6rem;
		margin-bottom: 0.8rem;
	}
	.trip {
		display: flex;
		flex-direction: column;
		gap: 0.4rem;
	}
	.details {
		white-space: pre-line;
	}
	.note {
		font-size: 0.78rem;
		color: var(--ink-soft);
		margin: 0;
	}
	.frame {
		overflow-x: auto;
		border: 1px solid var(--paper-edge);
		border-radius: 4px;
		background: color-mix(in srgb, var(--paper-hi) 60%, white 40%);
		padding: 0.6rem;
		/* hug the printed area rather than stretching past its last column,
		   staying left aligned with the rest of the card; a layout too wide to
		   fit fills the row and scrolls instead */
		width: max-content;
		max-width: 100%;
	}
	.grid {
		display: grid;
		grid-template-columns: repeat(var(--cols), 1ch);
		grid-auto-rows: 1.35em;
		font-family: var(--font-mono);
		font-size: 0.72rem;
		color: var(--ink);
		width: max-content;
	}
	.field {
		white-space: pre;
		overflow: visible;
	}
	.bold {
		font-weight: 600;
	}
	.italic {
		font-style: italic;
	}
	.small {
		font-size: 0.62rem;
	}
	.standard {
		font-size: 0.78rem;
		color: var(--ink-soft);
		margin: 0.4rem 0 0;
	}
</style>
