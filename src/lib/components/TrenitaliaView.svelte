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
			'Departs between',
			ticket.departureWindow ? `${ticket.departureWindow.from} and ${ticket.departureWindow.to}` : null
		],
		['Place', place || 'No reservation'],
		['PNR', ticket.pnr || null],
		['CP', ticket.cp || null],
		['Entitlement number', String(ticket.entitlementNumber)],
		['CartaFRECCIA', ticket.cartaFreccia === null ? null : String(ticket.cartaFreccia)],
		['Service code', service]
	]);
</script>

<SimpleTicketView
	title={`Train ${ticket.trainNumber}`}
	from={uicStationLabel(stations.value, ticket.originStation)}
	to={uicStationLabel(stations.value, ticket.destinationStation)}
	{rows}
	note="Data may be incomplete, specification unavailable."
/>
