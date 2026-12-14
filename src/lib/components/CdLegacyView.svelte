<script lang="ts">
	// SPDX-FileCopyrightText: 2026 ave
	// SPDX-License-Identifier: MIT OR EUPL-1.2

	import type { CdLegacyTicket } from '../tickets/cd/legacy.ts';
	import { fmtDateTimeOrNull } from '../tickets/format.ts';
	import { loadUicStations, uicStationName } from '../tickets/stations.ts';
	import SimpleTicketView, { type Row } from './SimpleTicketView.svelte';
	import UnidentifiedFields from './UnidentifiedFields.svelte';
	import { table } from './table.svelte.ts';

	let { ticket }: { ticket: CdLegacyTicket } = $props();

	// the raw code shows until the table lands
	const stations = table(loadUicStations);
	const station = (code: number) =>
		code ? (uicStationName(stations.value, code) ?? `UIC ${code}`) : null;

	const rows = $derived<Row[]>([
		['Valid from', fmtDateTimeOrNull(ticket.validFrom)],
		['Valid until', fmtDateTimeOrNull(ticket.validUntil)],
		['Ticket number', ticket.ticketNumber, 'code'],
		['Issued', fmtDateTimeOrNull(ticket.issued)],
		['Issued at', station(ticket.issuingStation)],
		['Point of sale', ticket.pointOfSale ? `POP${ticket.pointOfSale}` : null, 'code'],
		['Sale counter', String(ticket.saleCounter), 'code']
	]);
</script>

<SimpleTicketView
	title="ČD ticket"
	from={station(ticket.fromStation)}
	to={station(ticket.toStation)}
	fromTitle={ticket.fromStation ? `UIC ${ticket.fromStation}` : null}
	toTitle={ticket.toStation ? `UIC ${ticket.toStation}` : null}
	{rows}
	note={'The older ČD layout, for which no specification is published. The distance and fare are printed on the ticket but have not been found in the barcode.'}
/>

<UnidentifiedFields fields={ticket.unidentified} />
