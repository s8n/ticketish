<script lang="ts">
	// SPDX-FileCopyrightText: 2026 ave
	// SPDX-License-Identifier: MIT OR EUPL-1.2

	import { LIKELY_SERVICES, type TrenitaliaTicket } from '../tickets/trenitalia/trenitalia.ts';
	import { fmtDateOrNull } from '../tickets/format.ts';
	import SimpleTicketView, { type Row } from './SimpleTicketView.svelte';
	import { loadUicStations, uicStationLabel } from '../tickets/stations.ts';
	import { table } from './table.svelte.ts';

	let { ticket }: { ticket: TrenitaliaTicket } = $props();

	const stations = table(
		loadUicStations,
		() => ticket.originStation !== null || ticket.destinationStation !== null
	);

	const place = $derived(
		[ticket.coach ? `coach ${ticket.coach}` : null, ticket.seat ? `seat ${ticket.seat}` : null]
			.filter(Boolean)
			.join(' · ')
	);

	const service = $derived.by(() => {
		if (ticket.serviceCode === null) return null;
		const guess = LIKELY_SERVICES[ticket.serviceCode];
		return guess ? `${ticket.serviceCode} (probably ${guess})` : String(ticket.serviceCode);
	});

	const rows = $derived<Row[]>([
		['Departure', fmtDateOrNull(ticket.departureDate)],
		[
			ticket.unreserved ? 'Issued between' : 'Departs between',
			ticket.timeWindow ? `${ticket.timeWindow.from} and ${ticket.timeWindow.to}` : null
		],
		['Place', place || (ticket.unreserved ? 'No reservation' : null)],
		['PNR', ticket.pnr || null],
		['CP', ticket.cp || null],
		['Entitlement number', String(ticket.entitlementNumber)],
		['CartaFRECCIA', ticket.cartaFreccia === null ? null : String(ticket.cartaFreccia)],
		['Service code', service],
		[
			'Sold at',
			ticket.salesPoint
				? `office ${ticket.salesPoint.office}, terminal ${ticket.salesPoint.terminal}`
				: null
		]
	]);
</script>

<SimpleTicketView
	title={`Train ${ticket.trainNumber}`}
	from={uicStationLabel(stations.value, ticket.originStation)}
	to={uicStationLabel(stations.value, ticket.destinationStation)}
	{rows}
	note="Data may be incomplete, specification unavailable."
/>

<details class="raw">
	<summary>Unidentified fields ({ticket.unidentified.length} ranges)</summary>
	<dl class="unidentified">
		{#each ticket.unidentified as f (f.start)}
			<dt>{f.end - f.start === 1 ? `Bit ${f.start}` : `Bits ${f.start}–${f.end - 1}`}</dt>
			<dd>
				<code class="bits">{f.bits}</code>
				{#if f.value !== null && f.end - f.start > 1}<span class="value">= {f.value}</span>{/if}
				<span class="hint">{f.hint}</span>
			</dd>
		{/each}
	</dl>
</details>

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
	.bits {
		overflow-wrap: anywhere;
	}
	.value,
	.hint {
		color: var(--ink-soft);
	}
</style>
