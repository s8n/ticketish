<script lang="ts">
	// SPDX-FileCopyrightText: 2026 ave
	// SPDX-License-Identifier: MIT OR EUPL-1.2

	import type { RenfeTicket } from '../tickets/renfe/renfe.ts';
	import { loadRenfeStations, renfeStationLabel } from '../tickets/renfe/stations.ts';
	import { fmtDate } from '../tickets/format.ts';
	import { loadIssuerNames, ricsName } from '../tickets/uic/rics.ts';
	import SimpleTicketView, { type Row } from './SimpleTicketView.svelte';
	import { table } from './table.svelte.ts';
	import UnidentifiedFields from './UnidentifiedFields.svelte';

	let { ticket }: { ticket: RenfeTicket } = $props();

	// the names only come along when a Spanish ticket is shown
	const stations = table(loadRenfeStations);

	const hasRoute = $derived(!!(ticket.originCode || ticket.destinationCode));

	// the long form's issuer is a UIC company code
	const issuerNames = table(loadIssuerNames, () => !!ticket.companyCode);

	const via = $derived(
		ticket.viaCode
			? `${renfeStationLabel(stations.value, ticket.viaCode)} (code ${ticket.viaCode})`
			: null
	);

	const rows = $derived<Row[]>([
		[
			'Departure',
			`${fmtDate(ticket.departureDate)}${ticket.departureTime ? ` ${ticket.departureTime}` : ''}`
		],
		['Via', via],
		['Place', `coach ${ticket.coach} · seat ${ticket.seat}`],
		['Localizador', ticket.bookingReference, 'code'],
		['Combinado Cercanías', ticket.combinadoCercanias, 'code'],
		['Ticket number', ticket.ticketNumber, 'code'],
		[
			'Issuer',
			ticket.companyCode
				? `${ricsName(ticket.companyCode, issuerNames.value) ?? 'Unknown'} (UIC ${ticket.companyCode})`
				: null
		],
		// named by the specification and not explained, so shown as issued
		['Combined ticket', ticket.combinedTicket, 'code']
	]);
</script>

<SimpleTicketView
	title={`Train ${ticket.trainNumber}`}
	badge={ticket.variant === 'qr' ? 'short form' : null}
	from={hasRoute ? renfeStationLabel(stations.value, ticket.originCode) : null}
	to={hasRoute ? renfeStationLabel(stations.value, ticket.destinationCode) : null}
	fromTitle={ticket.originCode ? `code ${ticket.originCode}` : null}
	toTitle={ticket.destinationCode ? `code ${ticket.destinationCode}` : null}
	{rows}
/>

<UnidentifiedFields fields={ticket.unidentified} />
