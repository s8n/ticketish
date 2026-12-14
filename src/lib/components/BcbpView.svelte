<script lang="ts">
	// SPDX-FileCopyrightText: 2026 ave
	// SPDX-License-Identifier: MIT OR EUPL-1.2

	/**
	 * A boarding pass, one block per flight leg and one for the booking they
	 * share.
	 *
	 * BCBP names nothing: its airports and airlines are codes, and the tables
	 * that turn them back into places and carriers load on demand. Until they
	 * land, and for the codes they do not cover, the card shows what the pass
	 * itself prints.
	 */
	import type { BcbpLeg, BcbpTicket } from '../tickets/bcbp/bcbp.ts';
	import { fmtDate, fmtDateOrNull } from '../tickets/format.ts';
	import { describeYearlessDay } from '../tickets/dates.ts';
	import RouteLine from './RouteLine.svelte';
	import {
		airlineByAccountingCode,
		airlineLabel,
		airlineName,
		airportName,
		airportPlace,
		loadAirlines,
		loadAirports
	} from '../tickets/bcbp/codes.ts';
	import { table } from './table.svelte.ts';
	import type { Row } from './SimpleTicketView.svelte';

	let { ticket }: { ticket: BcbpTicket } = $props();

	// Both load on demand: until they land the codes show, which is what the
	// pass itself prints.
	const airports = table(loadAirports);
	const airlines = table(loadAirlines);

	const yesNo = (value: boolean | null) => (value === null ? null : value ? 'Yes' : 'No');

	/** Item 142 and item 143 together are the electronic ticket number. */
	const ticketNumber = (leg: BcbpLeg) =>
		leg.airlineNumericCode && leg.documentSerial
			? `${leg.airlineNumericCode} ${leg.documentSerial}`
			: (leg.documentSerial ?? null);

	/**
	 * The airline behind a designator, or the designator where there is none.
	 *
	 * Every one of these is asked as of the flight, not as of today. IATA
	 * reassigns two letter codes, so a pass out of a drawer has to be read
	 * against the day it was flown or it gets its successor's name. A pass
	 * with no issuing date gives no flight year, so there the question goes
	 * without a date and the answer is the code's current holder, which is
	 * wrong only for a code that has changed hands since the flight.
	 */
	const named = (code: string | null, on: string | null) =>
		code ? airlineLabel(airlines.value, code, on) : null;

	/**
	 * The same, with the designator kept beside it. For the two rows where the
	 * code appears nowhere else on the card, since the code is the part the
	 * pass actually says and the name is this app's reading of it.
	 */
	const namedWithCode = (code: string | null, on: string | null) => {
		if (!code) return null;
		const name = airlineName(airlines.value, code, on);
		return name ? `${name} (${code})` : code;
	};

	const frequentFlyer = (leg: BcbpLeg) =>
		[named(leg.frequentFlyerAirline, leg.flightDate), leg.frequentFlyerNumber]
			.filter(Boolean)
			.join(' ') || null;

	/**
	 * Whose stock the ticket was written on, where that is not the airline
	 * flying it. Item 142 is the accounting code the ticket bills under, which
	 * is a different numbering from the designator and does not change hands
	 * the way one does, so it is worth saying when the two disagree.
	 */
	const issuedOn = (leg: BcbpLeg) => {
		const billed = airlineByAccountingCode(airlines.value, leg.airlineNumericCode, leg.flightDate);
		const flying = airlineName(airlines.value, leg.operatingCarrier, leg.flightDate);
		return billed && billed !== flying ? billed : null;
	};

	/**
	 * The year comes from the issuing date, where the pass has one. Without
	 * it there is no year to give, so the day is shown as a month and day.
	 */
	const flightDate = (leg: BcbpLeg) =>
		leg.flightDate
			? `${fmtDate(leg.flightDate)} (year from the issue date)`
			: leg.yearlessFlightDate
				? `${describeYearlessDay(leg.yearlessFlightDate)}, year not on the pass`
				: null;

	const legRows = (leg: BcbpLeg): Row[] => [
		['Flight date', flightDate(leg)],
		// ElbView does the same: once a name is on the route line, the code it
		// came from should still be somewhere on the card.
		[
			'Airport codes',
			airportName(airports.value, leg.fromAirport) === leg.fromAirport &&
			airportName(airports.value, leg.toAirport) === leg.toAirport
				? null
				: `${leg.fromAirport} → ${leg.toAirport}`
		],
		['Cabin', leg.compartmentLabel ?? leg.compartment],
		['Seat', leg.seat],
		['Booking reference', leg.pnr],
		['Sequence', leg.sequence],
		['Status', leg.passengerStatusLabel ?? leg.passengerStatus],
		['Ticket number', ticketNumber(leg)],
		['Ticket issued on', issuedOn(leg)],
		// Only worth a row where the ticket was sold under someone else's code.
		[
			'Marketed by',
			leg.marketingCarrier === leg.operatingCarrier
				? null
				: namedWithCode(leg.marketingCarrier, leg.flightDate)
		],
		['Frequent flyer', frequentFlyer(leg)],
		['Baggage allowance', leg.freeBaggageAllowanceLabel],
		['Fast track', yesNo(leg.fastTrack)],
		// The seventh edition adds a selectee value it leaves the TSA to define,
		// so an unlabelled one is shown as the code it is.
		['Selectee', leg.selecteeLabel ?? leg.selectee],
		['Travel document check', leg.documentVerificationLabel ?? leg.documentVerification],
		// "0" is IDN1 in the list, but also what issuers write on ordinary fares
		[
			'Industry discount',
			leg.idAdIndicator === '0'
				? '0 (IDN1 in the code list, also written on fares with no discount)'
				: (leg.idAdIndicatorLabel ?? leg.idAdIndicator)
		],
		// item 21 names whoever wrote item 4, which need not be the carrier
		[
			ticket.issuerDesignator ? `Airline use (${ticket.issuerDesignator})` : 'Airline use',
			leg.airlineUse
		]
	];

	/**
	 * A count of 000 is not read as one bag, since only passes from before
	 * version 7 may have meant that by it.
	 */
	const bagCount = (count: number) =>
		count === 0 ? 'count 000' : `${count} bag${count === 1 ? '' : 's'}`;

	const bags = $derived(
		ticket.bagTags.map((t) => {
			const carrier = airlineByAccountingCode(
				airlines.value,
				t.carrierNumericCode,
				ticket.legs[0]?.flightDate ?? null
			);
			const about = [carrier, t.leadingDigitLabel ?? `type ${t.leadingDigit}`, bagCount(t.count)];
			return `${t.carrierNumericCode} ${t.initialTagNumber} (${about.filter(Boolean).join(', ')})`;
		})
	);

	/** Item 253: "E" is an electronic ticket; another value is shown as issued. */
	const electronicTicket = $derived(
		ticket.electronicTicketIndicator === null
			? null
			: ticket.electronicTicket
				? 'Yes'
				: ticket.electronicTicketIndicator
	);

	/** Item 5 against the legs actually read, where an issuer wrote fewer. */
	const legMismatch = $derived(
		ticket.legCount !== ticket.legs.length
			? `${ticket.legCount} declared, ${ticket.legs.length} in the record`
			: null
	);

	const bookingRows = $derived<Row[]>([
		['Passenger', ticket.passengerName],
		['Passenger type', ticket.passengerDescriptionLabel ?? ticket.passengerDescription],
		['Electronic ticket', electronicTicket],
		['Legs', legMismatch],
		['Checked in via', ticket.sourceOfCheckInLabel ?? ticket.sourceOfCheckIn],
		[
			'Pass issued via',
			ticket.sourceOfIssuance &&
				(ticket.sourceOfIssuanceLabel ?? ticket.sourceOfIssuance) +
					(ticket.sourceOfIssuanceUndeclared ? ' (written past the declared fields)' : '')
		],
		['Issued by', namedWithCode(ticket.issuerDesignator, ticket.legs[0]?.flightDate ?? null)],
		['Issued', fmtDateOrNull(ticket.issueDate)],
		['Bag tags', bags.join(', ') || null],
		['Standard', ticket.version === null ? null : `Resolution 792 version ${ticket.version}`],
		// Anything past the last field the record accounts for, and not read
		// as the undeclared item 14.
		['Unaccounted for', ticket.trailing]
	]);

	const visible = (rows: Row[]) =>
		rows.filter(([, v]) => v !== null && v !== undefined && v !== '');
</script>

<div class="bcbp">
	{#each ticket.legs as leg, i (i)}
		<section class="leg" class:block={i > 0}>
			<header>
				<span class="product">{leg.operatingCarrier} {leg.flightNumber ?? ''}</span>
				<span class="soft">
					{airlineLabel(airlines.value, leg.operatingCarrier, leg.flightDate)}{#if ticket.legs.length > 1}
						· leg {i + 1} of {ticket.legs.length}{/if}
				</span>
			</header>
			<!-- The codes stay in reach as hover text, since they are what the
			     pass prints and what a gate agent reads back. -->
			<RouteLine
				from={airportName(airports.value, leg.fromAirport)}
				to={airportName(airports.value, leg.toAirport)}
				fromTitle={[leg.fromAirport, airportPlace(airports.value, leg.fromAirport)]
					.filter(Boolean)
					.join(' · ')}
				toTitle={[leg.toAirport, airportPlace(airports.value, leg.toAirport)]
					.filter(Boolean)
					.join(' · ')}
				size="sm"
			/>
			<dl class="fields">
				{#each visible(legRows(leg)) as [label, value] (label)}
					<dt>{label}</dt>
					<dd>{value}</dd>
				{/each}
			</dl>
		</section>
	{/each}

	<section class="block">
		<header>
			<span class="element-name">{ticket.documentTypeLabel ?? 'Booking'}</span>
		</header>
		<dl class="fields">
			{#each visible(bookingRows) as [label, value] (label)}
				<dt>{label}</dt>
				<dd>{value}</dd>
			{/each}
		</dl>
	</section>

	{#if ticket.security}
		<details class="readout">
			<summary>Signature{ticket.security.type ? ` (type ${ticket.security.type})` : ''}</summary>
			<code class="text">{ticket.security.data}</code>
		</details>
	{/if}
</div>

<style>
	.bcbp {
		display: flex;
		flex-direction: column;
		gap: 0.7rem;
	}
	.leg {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
	}
	header {
		display: flex;
		gap: 0.6rem;
		align-items: baseline;
		flex-wrap: wrap;
	}
	.soft {
		color: var(--ink-soft);
		font-size: 0.82rem;
	}
	.element-name,
	summary {
		font-family: var(--font-display);
		text-transform: uppercase;
		letter-spacing: 0.08em;
		font-size: 0.74rem;
		color: var(--ink-soft);
	}
	summary {
		cursor: pointer;
	}
	.text {
		font-size: 0.78rem;
		word-break: break-all;
		display: block;
		margin-top: 0.2rem;
	}
</style>
