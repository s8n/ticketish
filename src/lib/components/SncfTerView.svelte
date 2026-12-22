<script lang="ts">
	// SPDX-FileCopyrightText: 2026 ave
	// SPDX-License-Identifier: MIT OR EUPL-1.2

	import type { SncfTerTicket, SncfTerTraveller } from '../tickets/sncf/ter.ts';
	import {
		digitClassLabel,
		fmtDateOrNull,
		fmtDateTimeOrNull,
		fmtPrice,
		routeCodes
	} from '../tickets/format.ts';
	import { loadSncfStations, sncfStationLabel } from '../tickets/stations.ts';
	import SimpleTicketView, { type Row } from './SimpleTicketView.svelte';
	import UnidentifiedFields from './UnidentifiedFields.svelte';
	import { table } from './table.svelte.ts';

	let { ticket }: { ticket: SncfTerTicket } = $props();

	// Loads on demand: until it lands the ids show.
	const stations = table(loadSncfStations);

	const origin = $derived(sncfStationLabel(stations.value, ticket.originCode));
	const destination = $derived(sncfStationLabel(stations.value, ticket.destinationCode));
	const codes = $derived(
		ticket.originCode && ticket.destinationCode
			? routeCodes([ticket.originCode, origin], [ticket.destinationCode, destination])
			: null
	);

	// the two words the field is known to hold, in English; any other as written
	const TYPES: Record<string, [one: string, many: string]> = {
		ADULTE: ['adult', 'adults'],
		ENFANT: ['child', 'children'],
		ENFANTE: ['child', 'children']
	};
	const traveller = ({ type, count }: SncfTerTraveller) =>
		`${count} ${TYPES[type]?.[count === 1 ? 0 : 1] ?? type}`;

	// a ticket for one day repeats its travel date here
	const oneDay = $derived(
		ticket.validFrom === ticket.travelDate && ticket.validUntil === ticket.travelDate
	);

	const rows = $derived<Row[]>([
		['Travel date', fmtDateOrNull(ticket.travelDate)],
		['Valid from', oneDay ? null : fmtDateOrNull(ticket.validFrom)],
		['Valid until', oneDay ? null : fmtDateOrNull(ticket.validUntil)],
		['Zone', ticket.zone],
		['Via', sncfStationLabel(stations.value, ticket.viaCode)],
		['Class', digitClassLabel(ticket.travelClass)],
		['Product', ticket.productName],
		['Tariff', ticket.tariffCode],
		['Passenger', [ticket.forename, ticket.surname].filter(Boolean).join(' ')],
		['Date of birth', fmtDateOrNull(ticket.dateOfBirth)],
		['Travellers', ticket.travellers.map(traveller).join(', ')],
		['Price', fmtPrice(ticket.priceCents ?? undefined)],
		['Purchased', fmtDateTimeOrNull(ticket.issuedAt)],
		['Ticket number', ticket.ticketNumber],
		['Station codes', codes],
		['Note', ticket.freeText]
	]);
</script>

<SimpleTicketView
	title={ticket.ticketType === 'A' ? 'TER pass' : 'TER ticket'}
	from={origin}
	to={destination}
	{rows}
/>
<UnidentifiedFields fields={ticket.unidentified} />
