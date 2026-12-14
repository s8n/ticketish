<script lang="ts">
	// SPDX-FileCopyrightText: 2026 ave
	// SPDX-License-Identifier: MIT OR EUPL-1.2

	import type { MavTicket } from '../tickets/mav/mav.ts';
	import { mavStationLabel, validUntil } from '../tickets/mav/mav.ts';
	import { fmtDateOrNull, fmtPrice, fmtZoned } from '../tickets/format.ts';
	import { loadIssuerNames, ricsName } from '../tickets/uic/rics.ts';
	import SimpleTicketView, { type Row } from './SimpleTicketView.svelte';
	import { loadUicStations } from '../tickets/stations.ts';
	import { loadMavStations } from '../tickets/mav/stations.ts';
	import { table } from './table.svelte.ts';

	let { ticket }: { ticket: MavTicket } = $props();

	// Versions up to 4 number stations by UIC code and later ones by MÁV's
	// own; only the table for the ticket's numbering loads, and the raw codes
	// show until it lands.
	const uicStations = table(loadUicStations, () => ticket.stationNumbering === 'uic');
	const mavStations = table(loadMavStations, () => ticket.stationNumbering === 'mav');

	// The operator of each leg is a company code, so it needs the same tables
	// the card header resolves its issuer against.
	const issuerNames = table(loadIssuerNames);

	const station = (id: number) =>
		mavStationLabel(ticket, { uic: uicStations.value, mav: mavStations.value }, id);

	const trip = $derived(ticket.trip);

	/** Local time, since a MÁV ticket is read where the train runs. */
	const fmtTime = (iso: string | null) => fmtZoned(iso, 'Europe/Budapest');

	/** Validity periods run to days, so minutes alone read badly. */
	function fmtMinutes(total: number): string | null {
		if (!total) return null;
		const days = Math.floor(total / 1440);
		const hours = Math.floor((total % 1440) / 60);
		const mins = total % 60;
		return (
			[
				days ? `${days}d` : null,
				hours ? `${hours}h` : null,
				mins ? `${mins}min` : null
			]
				.filter(Boolean)
				.join(' ') || '0min'
		);
	}

	/** The class in words, the raw character where it is neither. */
	const classOf = (c: string) => ({ '1': '1st class', '2': '2nd class' })[c] ?? c;

	const route = (ids: number[]) => (ids.length ? ids.map(station).filter(Boolean).join(' · ') : null);

	const rows = $derived<Row[]>([
		['Departs', fmtTime(trip?.departureTime ?? null)],
		['Class', trip ? classOf(trip.travelClass) : null],
		['Valid for', trip ? fmtMinutes(trip.validityMinutes) : null],
		['Valid until', trip ? fmtTime(validUntil(trip.departureTime, trip.validityMinutes)) : null],
		['Passengers', trip && trip.numPassengers > 1 ? String(trip.numPassengers) : null],
		['Via', trip ? route(trip.via) : null],
		['Return via', trip ? route(trip.viaReturn) : null],
		['Traveler', ticket.person?.name || null],
		['Born', fmtDateOrNull(ticket.person?.dateOfBirth)],
		['ID card', ticket.person?.idCardNumber],
		['Ticket number', ticket.ticketNumber],
		['Price', ticket.price ? fmtPrice(ticket.price, 'HUF', 0) : null],
		['Issued', fmtTime(ticket.issuedAt)],
		['Bought as', ticket.ticketMedium ?? `medium ${hex(ticket.ticketMediumCode)}`],
		// No mapping from these ids to product names is published anywhere.
		['Ticket type', trip ? hex(trip.ticketName) : null],
		['Discount', trip?.discountName ? hex(trip.discountName) : null],
		['Specimen', ticket.specimen ? 'yes' : null],
		['Signing key', String(ticket.signingKeyId)]
	]);

	function hex(n: number): string {
		return `0x${n.toString(16).padStart(8, '0')}`;
	}
</script>

<SimpleTicketView
	title={ticket.reservations[0]?.trainNumber
		? `Train ${ticket.reservations[0].trainNumber}`
		: 'MÁV ticket'}
	from={trip ? station(trip.departureStation) : null}
	to={trip ? station(trip.destinationStation) : null}
	{rows}
/>

{#each ticket.reservations as r, i (i)}
	<section class="block">
		<h4 class="block-title">Reservation</h4>
		<dl class="fields">
			<dt>Route</dt>
			<dd>{station(r.departureStation) ?? '–'} → {station(r.destinationStation) ?? '–'}</dd>
			{#if r.trainNumber}<dt>Train</dt>
				<dd>{r.trainNumber}</dd>{/if}
			{#if r.departureTime}<dt>Departs</dt>
				<dd>{fmtTime(r.departureTime)}</dd>{/if}
			{#if r.coach}<dt>Coach</dt>
				<dd>{r.coach}</dd>{/if}
			{#if r.seats.length}<dt>Seat{r.seats.length > 1 ? 's' : ''}</dt>
				<dd>{r.seats.join(', ')}</dd>{/if}
			{#if r.operatorRics}<dt>Operator</dt>
				<dd>{ricsName(r.operatorRics, issuerNames.value) ?? `RICS ${r.operatorRics}`}</dd>{/if}
			<dt>Ticket type</dt>
			<dd><code>{hex(r.ticketName)}</code></dd>
		</dl>
	</section>
{/each}

{#each ticket.supplements as s, i (i)}
	<section class="block">
		<h4 class="block-title">Supplement</h4>
		<dl class="fields">
			<dt>Route</dt>
			<dd>{station(s.departureStation) ?? '–'} → {station(s.destinationStation) ?? '–'}</dd>
			{#if s.validFrom}<dt>Valid from</dt>
				<dd>{fmtTime(s.validFrom)}</dd>{/if}
			{#if s.validityMinutes}<dt>Valid for</dt>
				<dd>{fmtMinutes(s.validityMinutes)}</dd>{/if}
			{#if validUntil(s.validFrom, s.validityMinutes)}<dt>Valid until</dt>
				<dd>{fmtTime(validUntil(s.validFrom, s.validityMinutes))}</dd>{/if}
			{#if s.travelClass}<dt>Class</dt>
				<dd>{classOf(s.travelClass)}</dd>{/if}
			{#if s.numPassengers > 1}<dt>Passengers</dt>
				<dd>{s.numPassengers}</dd>{/if}
			<dt>Ticket type</dt>
			<dd><code>{hex(s.ticketName)}</code></dd>
			{#if s.discountName}<dt>Discount</dt>
				<dd><code>{hex(s.discountName)}</code></dd>{/if}
		</dl>
	</section>
{/each}

{#each ticket.passes as p, i (i)}
	<section class="block">
		<h4 class="block-title">Pass</h4>
		<dl class="fields">
			<dt>Type</dt>
			<dd><code>{hex(p.passName)}</code></dd>
			{#if p.validFrom}<dt>Valid from</dt>
				<dd>{fmtTime(p.validFrom)}</dd>{/if}
			{#if p.validityMinutes}<dt>Valid for</dt>
				<dd>{fmtMinutes(p.validityMinutes)}</dd>{/if}
			{#if validUntil(p.validFrom, p.validityMinutes)}<dt>Valid until</dt>
				<dd>{fmtTime(validUntil(p.validFrom, p.validityMinutes))}</dd>{/if}
			{#if p.numPassengers > 1}<dt>Passengers</dt>
				<dd>{p.numPassengers}</dd>{/if}
			{#if p.discountNames.length}<dt>Discount{p.discountNames.length > 1 ? 's' : ''}</dt>
				<dd><code>{p.discountNames.map(hex).join(', ')}</code></dd>{/if}
		</dl>
	</section>
{/each}
