<script lang="ts">
	// SPDX-FileCopyrightText: 2026 ave
	// SPDX-License-Identifier: MIT OR EUPL-1.2

	import type { SncfETicket } from '../tickets/sncf/eticket.ts';
	import { fmtDateOrNull } from '../tickets/format.ts';
	import SimpleTicketView, { type Row } from './SimpleTicketView.svelte';
	import { loadBenerailStations, benerailStationLabel } from '../tickets/stations.ts';
	import { table } from './table.svelte.ts';

	let { ticket }: { ticket: SncfETicket } = $props();

	// Loads on demand: until it lands the mnemonics show.
	const stations = table(loadBenerailStations);

	const origin = $derived(benerailStationLabel(stations.value, ticket.originCode));
	const destination = $derived(benerailStationLabel(stations.value, ticket.destinationCode));
	// The mnemonics are what is actually in the barcode, so keep them visible
	// once the route line has been replaced by names.
	const codes = $derived(
		origin !== ticket.originCode || destination !== ticket.destinationCode
			? `${ticket.originCode} → ${ticket.destinationCode}`
			: null
	);

	const classLabel = $derived(
		{ '1': '1st class', '2': '2nd class' }[ticket.travelClass] ?? ticket.travelClass
	);

	const pad = (n: number) => String(n).padStart(2, '0');
	// no year in the record, so a day.month. stub is all that can be shown
	const travelDate = $derived(
		ticket.travelDate ? `${pad(ticket.travelDate.day)}.${pad(ticket.travelDate.month)}.` : null
	);

	const sequence = $derived(
		ticket.ticketInSequence && ticket.ticketsInSequence && ticket.ticketsInSequence > 1
			? `${ticket.ticketInSequence} of ${ticket.ticketsInSequence}`
			: null
	);

	const passenger = $derived([ticket.forename, ticket.surname].filter(Boolean).join(' '));

	const returnLeg = $derived(
		ticket.returnLeg
			? [
					`${benerailStationLabel(stations.value, ticket.returnLeg.originCode)} - ${benerailStationLabel(stations.value, ticket.returnLeg.destinationCode)}`,
					ticket.returnLeg.trainNumber ? `train ${ticket.returnLeg.trainNumber}` : null
				]
					.filter(Boolean)
					.join(' · ')
			: null
	);

	const rows = $derived<Row[]>([
		['Travel date', travelDate],
		['Class', classLabel],
		['Passenger', passenger],
		['Date of birth', fmtDateOrNull(ticket.dateOfBirth)],
		['PNR', ticket.pnr],
		['Ticket number', ticket.ticketNumber],
		['Customer reference', ticket.customerReference],
		['Tariff', ticket.tariffCode],
		['Station codes', codes],
		['Return', returnLeg],
		['Ticket', sequence],
		['Medium', ticket.mediumLabel ?? ticket.medium],
		['Barcode version', ticket.barcodeVersion.trim() || null],
		['Specimen', ticket.specimen ? 'Yes, not valid for travel' : null]
	]);
</script>

<SimpleTicketView
	title={`Train ${ticket.trainNumber}`}
	from={origin}
	to={destination}
	{rows}
/>
