<script lang="ts">
	// SPDX-FileCopyrightText: 2026 ave
	// SPDX-License-Identifier: MIT OR EUPL-1.2

	import type { NsbTicket } from '../tickets/nsb/nsb.ts';
	import { fmtDate } from '../tickets/format.ts';
	import SimpleTicketView, { type Row } from './SimpleTicketView.svelte';
	import UnidentifiedFields from './UnidentifiedFields.svelte';

	let { ticket }: { ticket: NsbTicket } = $props();

	const when = (date: string, time: string | null) =>
		time ? `${fmtDate(date)} ${time}` : fmtDate(date);

	const rows = $derived<Row[]>([
		['Departure', when(ticket.departureDate, ticket.departure)],
		['Arrival', when(ticket.arrivalDate, ticket.arrival)]
	]);
</script>

<SimpleTicketView
	title="NSB ticket"
	{rows}
	note={'Partly decoded. No specification for this format is published, and only the departure and arrival are placed: they cover everything this symbol does, one leg or the whole journey, and its stations, fare and reference number have not been found in it.'}
	undecoded={{ label: 'Undecoded payload', hex: ticket.bodyHex }}
/>

<UnidentifiedFields fields={ticket.unidentified} />
