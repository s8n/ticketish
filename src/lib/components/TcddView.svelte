<script lang="ts">
	// SPDX-FileCopyrightText: 2026 ave
	// SPDX-License-Identifier: MIT OR EUPL-1.2

	import type { TcddTicket } from '../tickets/tcdd/tcdd.ts';
	import { loadTcddStations, tcddStationName } from '../tickets/tcdd/stations.ts';
	import { fmtDateOrNull, fmtZoned } from '../tickets/format.ts';
	import SimpleTicketView, { type Row } from './SimpleTicketView.svelte';
	import { table } from './table.svelte.ts';
	import UnidentifiedFields from './UnidentifiedFields.svelte';

	let { ticket }: { ticket: TcddTicket } = $props();

	// the names only come along when a Turkish ticket is shown
	const stations = table(loadTcddStations);

	const hasRoute = $derived(!!(ticket.originCode || ticket.destinationCode));
	const station = (code: string) => tcddStationName(stations.value, code);

	const rows = $derived<Row[]>([
		['Departure', fmtDateOrNull(ticket.departure)],
		[
			'Place',
			ticket.coach || ticket.seat
				? [ticket.coach ? `car ${ticket.coach}` : null, ticket.seat ? `seat ${ticket.seat}` : null]
						.filter(Boolean)
						.join(' · ')
				: null
		],
		['Price', ticket.price ? `${ticket.price} TRY` : null],
		[
			'Full fare',
			ticket.fullPrice && ticket.fullPrice !== ticket.price ? `${ticket.fullPrice} TRY` : null
		],
		['PNR', ticket.printedPnr],
		['Ticket number', ticket.ticketNumber],
		['Purchased', fmtDateOrNull(ticket.purchased)],
		// written in UTC, shown at the time the ticket was read in
		['Booked', fmtZoned(ticket.booked, 'Europe/Istanbul')],
		['Checksum', ticket.checksum, 'code']
	]);
</script>

<SimpleTicketView
	title={`Train ${ticket.trainNumber}`}
	from={hasRoute ? station(ticket.originCode) : null}
	to={hasRoute ? station(ticket.destinationCode) : null}
	{rows}
	note={ticket.variant === 'tcddprod'
		? 'Data may be incomplete, specification unavailable.'
		: null}
/>

<UnidentifiedFields fields={ticket.unidentified} />
