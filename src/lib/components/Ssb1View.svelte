<script lang="ts">
	// SPDX-FileCopyrightText: 2026 ave
	// SPDX-License-Identifier: MIT OR EUPL-1.2

	import { SSB1_TICKET_TYPES, type Ssb1Ticket } from '../tickets/ssb/ssb1.ts';
	import { describeYearlessDay } from '../tickets/dates.ts';
	import { fmtSequence } from '../tickets/format.ts';
	import SimpleTicketView, { type Row } from './SimpleTicketView.svelte';
	import UnidentifiedFields from './UnidentifiedFields.svelte';

	let { ticket }: { ticket: Ssb1Ticket } = $props();

	const travelers = $derived(
		[
			ticket.numAdults ? `${ticket.numAdults} adult${ticket.numAdults === 1 ? '' : 's'}` : null,
			ticket.numChildren
				? `${ticket.numChildren} child${ticket.numChildren === 1 ? '' : 'ren'}`
				: null
		]
			.filter(Boolean)
			.join(', ')
	);

	// the record carries a day of the year and no year, so none is shown
	const from = $derived(describeYearlessDay(ticket.validFrom));
	const until = $derived(describeYearlessDay(ticket.validUntil));

	const rows = $derived<Row[]>([
		[
			'Departure',
			from ? `${from}${ticket.departureTime ? ` ${ticket.departureTime}` : ''}` : ticket.departureTime
		],
		['Valid until', until && until !== from ? until : null],
		['Train', ticket.trainNumber ? String(ticket.trainNumber) : null],
		[
			'Place',
			ticket.coachNumber || ticket.seat
				? [ticket.coachNumber ? `coach ${ticket.coachNumber}` : null, ticket.seat ? `seat ${ticket.seat}` : null]
						.filter(Boolean)
						.join(' · ')
				: null
		],
		['Class', ticket.travelClass ? `${ticket.travelClass}nd class`.replace('1nd', '1st') : null],
		['Travelers', travelers],
		['Segments', ticket.biSegment ? 'Bi-segment' : 'Single segment'],
		[
			'Ticket',
			fmtSequence(ticket.numberOfTickets?.index, ticket.numberOfTickets?.total)
		],
		['Overbooked', ticket.overbooked ? 'Yes' : null],
		['Reference', ticket.pnr || null],
		['Reservation', ticket.reservationReference ? String(ticket.reservationReference) : null],
		[
			'Frequent traveller',
			ticket.frequentTravelerId ? String(ticket.frequentTravelerId) : null,
			'code'
		],
		[
			'Corporate customer',
			ticket.corporateTravelerId ? String(ticket.corporateTravelerId) : null,
			'code'
		],
		[
			'Ticket type',
			ticket.ticketType
				? `${SSB1_TICKET_TYPES[ticket.ticketType] ?? 'Unknown'} (${ticket.ticketType})`
				: null
		]
	]);
</script>

<SimpleTicketView
	title="Ticket"
	badge={ticket.specimen ? 'Specimen' : null}
	from={ticket.departureStation}
	to={ticket.arrivalStation}
	{rows}
/>

<UnidentifiedFields fields={ticket.unidentified} />
