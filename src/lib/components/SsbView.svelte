<script lang="ts">
	// SPDX-FileCopyrightText: 2026 ave
	// SPDX-License-Identifier: MIT OR EUPL-1.2

	import {
		SNCF_RETAIL_CHANNELS,
		passCountryName,
		PASS_SUBTYPES,
		RESERVATION_SUBTYPES,
		type SsbEnvelope,
		type SsbOneTicketFlags,
		type SsbStation
	} from '../tickets/ssb/ssb.ts';
	import { fmtDate, fmtPrice } from '../tickets/format.ts';
	import { loadIssuerNames, ricsName } from '../tickets/uic/rics.ts';
	import { loadUicStations, uicStationName } from '../tickets/stations.ts';
	import RouteLine from './RouteLine.svelte';
	import UnidentifiedFields from './UnidentifiedFields.svelte';
	import { table } from './table.svelte.ts';

	let { envelope }: { envelope: SsbEnvelope } = $props();

	// Only some records number their stations by UIC; the table loads on demand
	// and the raw code shows until it lands.
	const stations = table(loadUicStations);

	// The issuer is a company code, and the card header resolves the same one:
	// without the tables here the two would disagree on one ticket, which reads
	// as a parsing bug rather than as a table that had not loaded.
	const issuerNames = table(loadIssuerNames);

	const r = $derived(envelope.data);
	const travelClass = $derived(
		r && 'travelClass' in r ? classLabel(r.travelClass, envelope.issuerRics) : null
	);

	/**
	 * 1 and 2 are first and second class. SNCF writes second class as 5, as
	 * zuegli reads it; any other code shows as it stands.
	 */
	function classLabel(code: number, issuer: number): string | null {
		if (code === 1) return '1st class';
		if (code === 2 || (code === 5 && issuer === 1187)) return '2nd class';
		return code ? `class code ${code}` : null;
	}

	function stationLabel(s: SsbStation): string {
		if (s.type === 'uic') return uicStationName(stations.value, s.value) ?? `UIC ${s.value}`;
		if (s.type === 'benerail') return `${s.value} (Benerail)`;
		if (s.type === 'other') return `code ${s.value}`;
		return s.value;
	}

	/** The bits of an information message that have a name. */
	const NAMED_CHECKS = 0x0001 | 0x0002 | 0x0080 | 0x0100 | 0x0200 | 0x0400 | 0x0800 | 0x1000 | 0x2000;

	/**
	 * The checks an information message asks an inspector to make, and the
	 * value as it stands where it has bits nothing names.
	 */
	function inspectionChecks(value: number, f: SsbOneTicketFlags): string[] {
		const other = value & ~NAMED_CHECKS;
		return [
			f.checkPassengerId ? 'passport' : null,
			f.checkPassengerRailPass ? 'railway card' : null,
			f.checkFareDiscounts ? 'fare discount' : null,
			f.checkInCard ? 'check-in card' : null,
			f.securePaper ? 'secure paper' : null,
			f.zoneTravelDocument ? 'zone travel document' : null,
			f.containsZoneComponent ? 'zone component' : null,
			f.additionalPaymentTicket ? 'additional payment' : null,
			f.reservationOnlyTicket ? 'reservation only' : null,
			other ? `other bits ${other}` : null
		].filter((x): x is string => x !== null);
	}

	function travelers(adults: number, children: number): string {
		return [
			`${adults} adult${adults === 1 ? '' : 's'}`,
			children ? `${children} child${children === 1 ? '' : 'ren'}` : null
		]
			.filter(Boolean)
			.join(', ');
	}
</script>

<div class="ssb">
	{#if r}
		<header>
			<span class="product">
				{#if r.kind === 'ns-keycard'}{r.productName}
				{:else if r.kind === 'reservation'}{RESERVATION_SUBTYPES[r.subType] ?? 'Reservation'}
				{:else if r.kind === 'non-reservation'}Travel ticket
				{:else if r.kind === 'group'}Group ticket
				{:else if r.kind === 'cd-oneticket'}OneTicket
				{:else}{PASS_SUBTYPES[r.subType] ? `${PASS_SUBTYPES[r.subType]} pass` : 'Pass'}{/if}
			</span>
			{#if travelClass}<span class="chip">{travelClass}</span>{/if}
			{#if r.specimen}<span class="chip specimen">Specimen</span>{/if}
		</header>

		{#if r.kind !== 'ns-keycard' && r.kind !== 'pass' && r.departureStation && r.arrivalStation}
			<RouteLine
				from={stationLabel(r.departureStation)}
				to={stationLabel(r.arrivalStation)}
				size="sm"
			/>
		{/if}

		<dl class="fields">
			{#if r.kind === 'ns-keycard'}
				<dt>Card number</dt>
				<dd><code>{r.cardId}</code></dd>
				<dt>Valid</dt>
				<dd>{fmtDate(r.validityStart)} – {fmtDate(r.validityEnd)}</dd>
				<dt>Issued</dt>
				<dd>{fmtDate(r.issuingDate)}</dd>
				<dt>Travelers</dt>
				<dd>{travelers(r.numAdults, r.numChildren)}</dd>
				{#if r.numTravelDays}<dt>Travel days</dt>
					<dd>{r.numTravelDays}</dd>{/if}
				{#if r.stationUic}<dt>Station</dt>
					<dd>{uicStationName(stations.value, r.stationUic) ?? `UIC ${r.stationUic}`}</dd>{/if}
				<dt>Product code</dt>
				<dd><code>{r.productCode}</code></dd>
				<dt>Card version</dt>
				<dd><code>{r.version}</code></dd>
			{:else}
				{#if r.kind === 'reservation'}
					<dt>Departure</dt>
					<dd>{fmtDate(r.departure)}</dd>
					<dt>Train</dt>
					<dd>
						{r.trainNumber || '?'}
						{#if r.coachNumber}· coach {r.coachNumber}{/if}
						{#if r.seatNumber}· seat {r.seatNumber}{/if}
						{#if r.overbooked}<span class="warn">· overbooked</span>{/if}
					</dd>
				{:else if r.validityStart}
					<dt>Valid</dt>
					<dd>{fmtDate(r.validityStart)} – {fmtDate(r.validityEnd)}</dd>
				{:else}
					<dt>Valid</dt>
					<dd>Open date, to be activated · until {fmtDate(r.validityEnd)}</dd>
				{/if}
				{#if r.kind === 'reservation' || r.kind === 'pass'}
					<dt>Sub-type</dt>
					<dd>
						{(r.kind === 'pass' ? PASS_SUBTYPES : RESERVATION_SUBTYPES)[r.subType] ?? 'Unknown'}
						<span class="soft">({r.subType})</span>
					</dd>
				{/if}
				{#if r.kind === 'pass'}
					{#if r.travelDays}<dt>Travel days</dt>
						<dd>{r.travelDays}</dd>{/if}
					{#if r.countries.length}
						<dt>Countries</dt>
						<dd>{r.countries.map((c) => passCountryName(c)).join('; ')}</dd>
					{/if}
				{/if}
				{#if r.kind === 'non-reservation' && r.sncf}
					{@const f = r.sncf}
					<dt>Tariff</dt>
					<dd><code>{f.tariffCode}</code></dd>
					<dt>Price</dt>
					<dd>{fmtPrice(f.price)}</dd>
					<dt>Distance</dt>
					<dd>{f.distanceKm} km</dd>
					{#if f.via}<dt>Via</dt>
						<dd><code>{f.via}</code></dd>{/if}
					{#if f.zones.length}<dt>Zones</dt>
						<dd>{f.zones.join(', ')}</dd>{/if}
					<dt>Route</dt>
					<dd>{f.routeConstraint ? 'Constrained' : 'Not constrained'}</dd>
					<dt>Contract provider</dt>
					<dd>{f.contractProvider === 2 ? 'SNCF' : f.contractProvider}</dd>
					<dt>Network</dt>
					<dd><code>{f.networkId}</code></dd>
					<dt>Sold through</dt>
					<dd>
						{SNCF_RETAIL_CHANNELS[f.retailChannel] ?? f.retailChannel}
						{#if f.terminalId}<span class="soft">· terminal {f.terminalId}</span>{/if}
					</dd>
					<dt>Payment method</dt>
					<dd><code>{f.paymentMethod}</code></dd>
				{/if}
				{#if r.kind === 'non-reservation' && r.cd}
					{@const f = r.cd}
					{#if f.price !== null}<dt>Price</dt>
						<dd>{fmtPrice(f.price, 'CZK')}</dd>{/if}
					{#if f.distanceKm !== null}<dt>Distance</dt>
						<dd>{f.distanceKm} km</dd>{/if}
					{#if f.upok}<dt>UPOK</dt>
						<dd><code>{f.upok}</code></dd>{/if}
				{/if}
				{#if r.kind === 'group'}
					{#if r.groupLeader}<dt>Group leader</dt>
						<dd>{r.groupLeader}</dd>{/if}
					{#if r.countermark}<dt>Countermark</dt>
						<dd>{r.countermark}</dd>{/if}
				{/if}
				{@const checks = inspectionChecks(r.informationMessage, r.informationFlags)}
				{#if checks.length}
					<dt>Inspection</dt>
					<dd>{checks.join(', ')}</dd>
				{/if}
				{#if (r.kind === 'non-reservation' || r.kind === 'group' || r.kind === 'cd-oneticket') && r.returnIncluded}
					<dt>Return</dt>
					<dd>Included</dd>
				{/if}
				<dt>Travelers</dt>
				<dd>{travelers(r.numAdults, r.numChildren)}</dd>
				{#if r.pnr}<dt>{r.kind === 'cd-oneticket' ? 'SJT number' : 'Reference'}</dt>
					<dd><code>{r.pnr}</code></dd>{/if}
				<dt>Issued</dt>
				<dd>{fmtDate(r.issuingDate)}</dd>
			{/if}
			{#if 'extraText' in r && r.extraText}
				<dt>Notes</dt>
				<dd class="small">{r.extraText}</dd>
			{/if}
		</dl>

		{#if r.kind === 'non-reservation' && r.cd}
			<UnidentifiedFields fields={r.cd.unidentified} />
		{:else if r.kind === 'ns-keycard'}
			<UnidentifiedFields fields={r.unidentified} />
		{/if}
	{:else}
		<p class="note">{envelope.unsupported ?? 'This SSB ticket type is not decoded yet.'}</p>
		{#if envelope.unidentified}
			<p class="note">
				Version 15 is the one B.12 reserves for domestic use: the header is the standard one, the
				body is ZSSK's own, and only the header is read.
			</p>
			<UnidentifiedFields fields={envelope.unidentified} />
		{:else}
			<details class="readout">
				<summary>Raw body ({envelope.bodyHex.length / 2} bytes)</summary>
				<code class="hex-block">{envelope.bodyHex}</code>
			</details>
		{/if}
	{/if}

	<dl class="fields divider">
		<dt>Ticket type</dt>
		<dd>{envelope.ticketTypeName} <span class="soft">({envelope.ticketType})</span></dd>
		<dt>Issuer</dt>
		<dd>{ricsName(envelope.issuerRics, issuerNames.value) ?? `RICS ${envelope.issuerRics}`}</dd>
		<dt>Version</dt>
		<dd>{envelope.version} <span class="soft">· key {envelope.keyId}</span></dd>
	</dl>
</div>

<style>
	.ssb {
		display: flex;
		flex-direction: column;
		gap: 0.7rem;
	}
	header {
		display: flex;
		gap: 0.6rem;
		align-items: baseline;
		flex-wrap: wrap;
	}
	/* A shade larger than the shared one: an SSB record carries little else. */
	.product {
		font-size: 1.25rem;
	}
	.chip {
		color: var(--rail-blue);
	}
	.chip.specimen {
		color: var(--signal-red);
	}
	dd.small {
		font-size: 0.8rem;
	}
	.warn {
		color: var(--signal-red);
	}
	.note {
		margin: 0;
		font-size: 0.85rem;
		color: var(--ink-soft);
	}
	summary {
		cursor: pointer;
		font-size: 0.8rem;
		color: var(--ink-soft);
	}
</style>
