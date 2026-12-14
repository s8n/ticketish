<script lang="ts">
	// SPDX-FileCopyrightText: 2026 ave
	// SPDX-License-Identifier: MIT OR EUPL-1.2

	import { LIKELY_SERVICES, type TrenitaliaTicket } from '../tickets/trenitalia/trenitalia.ts';
	import { describeYearlessDay } from '../tickets/dates.ts';
	import SimpleTicketView, { type Row } from './SimpleTicketView.svelte';
	import { loadUicStations, uicStationLabel } from '../tickets/stations.ts';
	import { table } from './table.svelte.ts';
	import UnidentifiedFields from './UnidentifiedFields.svelte';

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
		['Travel day', describeYearlessDay(ticket.travelDay)],
		[
			// a named train's slot is most likely its departure, a reading of
			// the tickets seen; an open ticket's is when it was sold
			ticket.trainNumber ? 'Probably departs between' : 'Issued between',
			ticket.timeWindow ? `${ticket.timeWindow.from} and ${ticket.timeWindow.to}` : null
		],
		['Place', place || (ticket.unreserved ? 'No reservation' : null)],
		['PNR', ticket.pnr || null],
		['CP', ticket.cp || null],
		['Ticket number', String(ticket.ticketNumber)],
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

<UnidentifiedFields fields={ticket.unidentified} />
