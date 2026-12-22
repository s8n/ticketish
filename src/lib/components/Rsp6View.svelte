<script lang="ts">
	// SPDX-FileCopyrightText: 2026 ave
	// SPDX-License-Identifier: MIT OR EUPL-1.2

	import {
		COUPON_LABELS,
		LIMITED_TO_0430,
		rsp6LastDay,
		type Rsp6PurchaseData,
		type Rsp6Ticket,
		type Rsp6TicketData,
		type Rsp6RailcardData
	} from '../tickets/rsp/rsp6.ts';
	import { fmtDate, fmtDuration, fmtTravellers } from '../tickets/format.ts';
	import { loadNlcNames, nlcEntry, nlcLabel } from '../tickets/rsp/nlc.ts';
	import {
		discountName,
		loadFareNames,
		paddedDiscountCode,
		paddedRouteCode,
		routeName,
		ticketTypeName
	} from '../tickets/rsp/fares.ts';
	import HexBlock from './HexBlock.svelte';
	import RouteLine from './RouteLine.svelte';
	import UnidentifiedFields from './UnidentifiedFields.svelte';
	import { table } from './table.svelte.ts';

	let { ticket }: { ticket: Rsp6Ticket } = $props();

	// The NLC table is large, so it loads only once an RSP ticket is on screen.
	const nlcNames = table(loadNlcNames);

	// so are the fare code names, and only for a travel ticket
	const fareNames = table(loadFareNames, () => ticket.data?.kind === 'ticket');

	const station = (code: string) => nlcLabel(nlcNames.value, code);
	const crs = (code: string) => nlcEntry(nlcNames.value, code)?.c;

	const data = $derived(ticket.data);
	const t = $derived(data?.kind === 'ticket' ? (data as Rsp6TicketData) : null);
	const rc = $derived(data?.kind === 'railcard' ? (data as Rsp6RailcardData) : null);

	const price = $derived(
		t?.purchase ? `£${(t.purchase.pricePence / 100).toFixed(2)}` : null
	);


	/** zuegli's names for the spec version field, which counts round from 2. */
	const SPEC_VERSIONS: Record<number, string> = { 2: '2.0', 3: '2.1', 0: '2.2', 1: '2.3' };

	const DEPART_LABELS: Record<Rsp6TicketData['departTimeFlag'], string> = {
		notSet: 'time not specified',
		validAfter: 'valid after',
		specificDeparture: 'specific departure',
		suggestedDeparture: 'suggested departure'
	};

	/** The people a group ticket covers besides the lead passenger. */
	const companions = (p: Rsp6PurchaseData) =>
		fmtTravellers(p.additionalAdults, p.additionalChildren);

	/** The start, without the midnight a ticket with no time carries. */
	const startText = (t: Rsp6TicketData) =>
		t.departTimeFlag === 'notSet' && t.startDate.endsWith('T00:00')
			? fmtDate(t.startDate.slice(0, 10))
			: fmtDate(t.startDate);

</script>

<div class="rsp">
	{#if !ticket.keyRecovered}
		<p class="error">
			Could not recover the ticket payload: {ticket.error}. The reference and issuer below come
			from the unencrypted part of the barcode.
		</p>
	{:else if ticket.error}
		<p class="error">Payload recovered but not parsed: {ticket.error}</p>
	{/if}

	{#if t && (t.mandatoryManualCheck || t.nonRevenue)}
		<p class="warning">
			{[
				t.mandatoryManualCheck && 'Must be checked by hand',
				t.nonRevenue && 'Non-revenue ticket'
			]
				.filter(Boolean)
				.join('. ')}.
		</p>
	{/if}

	{#if t}
		<!-- The three letter station code, kept beside the name the way a ticket
		     office screen shows it. -->
		{#snippet originCrs()}{#if crs(t.originNlc)}<span class="crs">{crs(t.originNlc)}</span>{/if}{/snippet}
		{#snippet destinationCrs()}{#if crs(t.destinationNlc)}<span class="crs">{crs(t.destinationNlc)}</span
			>{/if}{/snippet}
		<RouteLine
			from={station(t.originNlc)}
			to={station(t.destinationNlc)}
			fromTitle={t.originNlc ? `NLC ${t.originNlc}` : null}
			toTitle={t.destinationNlc ? `NLC ${t.destinationNlc}` : null}
			fromBadge={originCrs}
			toBadge={destinationCrs}
			size="sm"
		/>
		<dl class="fields">
			<dt>Fare</dt>
			<dd>
				{#if ticketTypeName(fareNames.value, t.fareLabel)}
					{ticketTypeName(fareNames.value, t.fareLabel)} <code>{t.fareLabel}</code>
				{:else}
					{t.fareLabel}
				{/if}
				<span class="soft">(Lennon {t.lennonTicketType})</span>
			</dd>
			<dt>Class</dt>
			<dd>{t.standardClass ? 'Standard' : 'First'}</dd>
			<dt>Coupon</dt>
			<dd>{COUPON_LABELS[t.couponType]}{t.childTicket ? ' · child' : ''}</dd>
			<dt>Valid from</dt>
			<dd>
				{startText(t)}
				{#if t.departTimeFlag !== 'notSet'}<span class="soft">({DEPART_LABELS[t.departTimeFlag]})</span
					>{/if}
			</dd>
			{#if t.purchase}
				{@const days = t.purchase.daysAfterStart}
				<dt>Validity</dt>
				<dd>{days ? `${days + 1} days, to ${fmtDate(rsp6LastDay(t))}` : '1 day'}</dd>
				{#if companions(t.purchase)}<dt>Travelling with</dt>
					<dd>{companions(t.purchase)}</dd>{/if}
			{/if}
			{#if t.bidirectional}<dt>Direction</dt>
				<dd>Either way</dd>{/if}
			{#if t.carnetCount}<dt>Carnet</dt>
				<dd>{t.carnetCount}</dd>{/if}
			{#if t.limitedDurationCode}
				<dt>Lasts</dt>
				<dd>
					{t.limitedDurationMinutes !== null
						? `${fmtDuration(t.limitedDurationMinutes)} from the start`
						: t.limitedDurationCode === LIMITED_TO_0430
							? 'until 04:30 the day after'
							: `code ${t.limitedDurationCode}`}
				</dd>
			{/if}
			<dt>Route</dt>
			<dd>
				{routeName(fareNames.value, t.routeCode) ?? 'Route'}
				<code>{paddedRouteCode(t.routeCode)}</code>
			</dd>
			{#if t.viaLondon}<dt>Via London</dt>
				<dd>Yes</dd>{/if}
			{#if t.interchangeNlc}<dt>Interchange</dt>
				<dd>{station(t.interchangeNlc)}</dd>{/if}
			{#if t.purchase?.validityCode}<dt>Validity or restriction code</dt>
				<dd><code>{t.purchase.validityCode}</code></dd>{/if}
			{#if t.supplementCode}<dt>Supplement</dt>
				<dd><code>{t.supplementCode}</code></dd>{/if}
			{#if t.discountCode}<dt>Discount</dt>
				<dd>
					{discountName(fareNames.value, t.discountCode) ?? 'Code'}
					<code>{paddedDiscountCode(t.discountCode)}</code>
				</dd>{/if}
			{#if price}<dt>Price</dt>
				<dd>{price}{#if t.purchase?.discounted}<span class="soft"> (discounted)</span>{/if}</dd>{/if}
			{#if t.purchase}
				<dt>Purchased</dt>
				<dd>{fmtDate(t.purchase.purchaseDate)}</dd>
				{#if t.purchase.purchaseReference}
					<dt>Purchase ref</dt>
					<dd><code>{t.purchase.purchaseReference}</code></dd>
				{/if}
			{/if}
			{#if t.sellingNlc}<dt>Sold by</dt>
				<dd>{station(t.sellingNlc)}</dd>{/if}
			{#if t.printFreeUse}<dt>Notes</dt>
				<dd class="small">{t.freeUse || '(flagged, but empty)'}</dd>{/if}
			{#if t.passengerId}
				<dt>Passenger ID</dt>
				<dd><code>{t.passengerIdCode ?? t.passengerId}</code></dd>
			{/if}
			{#if t.parentTicketReference}
				<!-- a parent ticket's reference on an excess; older tickets can have
				     the passenger's name in the same bits -->
				<dt>Parent ref or name</dt>
				<dd><code>{t.parentTicketReference}</code></dd>
			{/if}
			{#if t.passengerGender}<dt>Gender code</dt>
				<dd>{t.passengerGender}</dd>{/if}
			<dt>Barcode</dt>
			<dd>
				RSP6 {SPEC_VERSIONS[t.specVersion]}, version {t.barcodeVersion}{#if t.checksum}, check character <code>{t.checksum}</code>{/if}
			</dd>
		</dl>
		{#if t.reservations.length}
			<dl class="fields">
				{#each t.reservations as r, i (i)}
					<dt>Reservation</dt>
					<dd>{r.serviceId}{r.coach ? ` · coach ${r.coach}` : ''}{r.seat ? ` · seat ${r.seat}` : ''}</dd>
				{/each}
			</dl>
		{/if}
	{:else if rc}
		{#if rc.mandatoryManualCheck || rc.nonRevenue}
			<p class="warning">
				{[rc.mandatoryManualCheck && 'Must be checked by hand', rc.nonRevenue && 'Non-revenue']
					.filter(Boolean)
					.join('. ')}.
			</p>
		{/if}
		<dl class="fields">
			<dt>Railcard</dt>
			<dd>{rc.railcardTypeName} <code>{rc.railcardNumber}</code></dd>
			<dt>Holder</dt>
			<dd>{rc.passenger1}{rc.passenger2 ? ` & ${rc.passenger2}` : ''}</dd>
			<dt>Valid</dt>
			<dd>{fmtDate(rc.startDate)} – {fmtDate(rc.endDate)}</dd>
			<dt>Purchased</dt>
			<dd>{fmtDate(rc.purchaseDate)}</dd>
			{#if rc.sellingNlc}<dt>Sold by</dt>
				<dd>{station(rc.sellingNlc)}</dd>{/if}
			<dt>Sold on</dt>
			<dd>
				machine {rc.sellingMachineNumber}, transaction {rc.sellingTransactionNumber}
				<span class="soft">(machine type {rc.sellingMachineType})</span>
			</dd>
			{#if rc.issuerId}<dt>Issuer ID</dt>
				<dd><code>{rc.issuerId}</code></dd>{/if}
			{#if rc.ticketReference}<dt>Reference</dt>
				<dd><code>{rc.ticketReference}</code></dd>{/if}
			{#if rc.noIpe}<dt>No IPE</dt>
				<dd>Set</dd>{/if}
			{#if rc.freeUse}<dt>Notes</dt>
				<dd class="small">{rc.freeUse}</dd>{/if}
			<dt>Barcode</dt>
			<dd>
				RSP6 {SPEC_VERSIONS[rc.specVersion]}, version {rc.barcodeVersion}{#if rc.checksum}, check
					character <code>{rc.checksum}</code>{/if}
			</dd>
		</dl>
	{/if}

	{#if data}<UnidentifiedFields fields={data.unidentified} />{/if}

	{#if ticket.additionalHex}
		<HexBlock class="raw" label="Unsigned data after the ticket" hex={ticket.additionalHex} />
	{/if}

	<dl class="fields divider">
		<dt>Ticket ref</dt>
		<dd><code>{ticket.ticketRef}</code></dd>
		{#if ticket.utn}
			<!-- the reference read as a UTN: day of issue, machine, transaction -->
			<dt>Issued</dt>
			<dd>
				{#if ticket.utn.issueDate}
					{fmtDate(ticket.utn.issueDate)}
				{:else}
					Day {ticket.utn.dayOfIssue} of a five year cycle
					<span class="soft">(the ticket's own dates do not say which)</span>
				{/if}
			</dd>
			<dt>Machine</dt>
			<dd>{ticket.utn.machine}, transaction {ticket.utn.transaction}</dd>
		{/if}
		<dt>Issuer</dt>
		<dd>RSP issuer {ticket.issuerId}</dd>
	</dl>
</div>

<style>
	.rsp {
		display: flex;
		flex-direction: column;
		gap: 0.7rem;
	}
	.warning {
		margin: 0;
		font-size: 0.85rem;
		font-weight: 600;
		color: var(--signal-red);
	}
	.error {
		margin: 0;
		font-size: 0.85rem;
		color: var(--signal-red);
	}
	.crs {
		font-family: var(--font-mono);
		font-size: 0.7rem;
		font-weight: 400;
		color: var(--ink-soft);
		margin-left: 0.35rem;
		vertical-align: 0.15em;
	}
	.small {
		font-size: 0.8rem;
	}
</style>
