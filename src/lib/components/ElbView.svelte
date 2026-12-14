<script lang="ts">
	// SPDX-FileCopyrightText: 2026 ave
	// SPDX-License-Identifier: MIT OR EUPL-1.2

	import {
		elbClassLabel,
		elbValidityDoubtful,
		type ElbSegment,
		type ElbTicket
	} from '../tickets/elb/elb.ts';
	import { fmtDate, fmtDateOrNull } from '../tickets/format.ts';
	import SimpleTicketView, { type Row } from './SimpleTicketView.svelte';
	import { loadBenerailStations, benerailStationLabel } from '../tickets/stations.ts';
	import { table } from './table.svelte.ts';
	import { loadIssuerNames, ricsName } from '../tickets/uic/rics.ts';
	import UnidentifiedFields from './UnidentifiedFields.svelte';

	let { ticket }: { ticket: ElbTicket } = $props();

	// Loads on demand: until it lands the mnemonics show.
	const stations = table(loadBenerailStations);
	// Only Eurostar's tickets name a carrier, so only they wait for the table.
	const issuerNames = table(loadIssuerNames, () => ticket.carrier !== null);

	const carrier = $derived.by(() => {
		if (!ticket.carrier) return null;
		const name = ricsName(ticket.carrier, issuerNames.value);
		return name ? `${ticket.carrier} (${name})` : ticket.carrier;
	});

	const outward = $derived(ticket.segments[0]);
	const inward = $derived(ticket.segments[1] ?? null);

	const origin = $derived(benerailStationLabel(stations.value, outward.departureStation));
	const destination = $derived(benerailStationLabel(stations.value, outward.arrivalStation));
	// The mnemonics are what is actually in the barcode, so keep them visible
	// once the route line has been replaced by names.
	const codes = $derived(
		origin !== outward.departureStation || destination !== outward.arrivalStation
			? `${outward.departureStation} → ${outward.arrivalStation}`
			: null
	);

	const place = (s: ElbSegment) =>
		[s.coach ? `coach ${s.coach}` : null, s.seat ? `seat ${s.seat}` : null]
			.filter(Boolean)
			.join(' · ');

	const passengers = $derived(
		[
			ticket.numAdults ? `${ticket.numAdults} adult${ticket.numAdults > 1 ? 's' : ''}` : null,
			ticket.numChildren
				? `${ticket.numChildren} child${ticket.numChildren > 1 ? 'ren' : ''}`
				: null
		]
			.filter(Boolean)
			.join(', ')
	);

	const sequence = $derived(
		ticket.ticketInSequence && ticket.ticketsInSequence && ticket.ticketsInSequence > 1
			? `${ticket.ticketInSequence} of ${ticket.ticketsInSequence}`
			: null
	);

	/** The return leg, named the same way as the outward one. */
	const returnLeg = $derived(
		inward
			? [
					`${benerailStationLabel(stations.value, inward.departureStation)} - ${benerailStationLabel(stations.value, inward.arrivalStation)}`,
					inward.trainNumber ? `train ${inward.trainNumber}` : null,
					fmtDateOrNull(inward.departureDate),
					place(inward) || null,
					elbClassLabel(inward.travelClass),
					inward.tariffCode ? `tariff ${inward.tariffCode}` : null,
					inward.classOfService ? `service ${inward.classOfService}` : null,
					inward.securityCode ? `anti-fraud code ${inward.securityCode}` : null
				]
					.filter(Boolean)
					.join(' · ')
			: null
	);

	const signature = $derived(
		ticket.signature
			? {
					label: 'Signature',
					hex: Array.from(ticket.signature, (b) => b.toString(16).padStart(2, '0')).join('')
				}
			: null
	);

	const rows = $derived<Row[]>([
		['Travel date', fmtDateOrNull(outward.departureDate)],
		['Class', elbClassLabel(outward.travelClass)],
		['Place', place(outward)],
		['Passengers', passengers],
		['PNR', ticket.pnr],
		['Ticket number', `${ticket.ticketCode}${ticket.ticketNumber}`],
		['Carrier', carrier],
		['Ticket', sequence],
		['Tariff', outward.tariffCode],
		['Service', outward.classOfService],
		['Anti-fraud code', outward.securityCode, 'code'],
		['Traveller type', ticket.travelerType],
		['Station codes', codes],
		['Return', returnLeg],
		// a seal not in the shifted hex form is shown as written
		['Seal', ticket.signature ? null : ticket.seal, 'code'],
		['Issued', fmtDateOrNull(ticket.issuedDate)],
		// the record's only year is one digit, so say what it was taken to mean
		[
			'Year digit',
			ticket.year !== null ? `${ticket.yearDigit} (read as ${ticket.year})` : ticket.yearDigit.trim()
		],
		['Barcode version', ticket.barcodeVersion.trim()],
		[
			'Specimen flag',
			ticket.specimen
				? 'Set, but genuine tickets set it too, so this is probably not a specimen'
				: null
		],
		[
			'Valid',
			ticket.validFrom || ticket.validUntil
				? `${fmtDate(ticket.validFrom)} – ${fmtDate(ticket.validUntil)}` +
					(elbValidityDoubtful(ticket)
						? ' (starts after the departure, so not to be relied on)'
						: '')
				: null
		]
	]);
</script>

<SimpleTicketView
	title={outward.trainNumber ? `Train ${outward.trainNumber}` : 'Ticket'}
	from={origin}
	to={destination}
	{rows}
	undecoded={signature}
/>

<UnidentifiedFields fields={ticket.unidentified} />
