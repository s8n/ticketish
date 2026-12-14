<script lang="ts">
	// SPDX-FileCopyrightText: 2026 ave
	// SPDX-License-Identifier: MIT OR EUPL-1.2

	import type { SwissPassTicket } from '../tickets/swisspass/swisspass.ts';
	import { fmtZurich } from '../tickets/swisspass/swisspass.ts';
	import { loadNovaOrgs, novaOrgLabel } from '../tickets/swisspass/orgs.ts';
	import RouteLine from './RouteLine.svelte';
	import { table } from './table.svelte.ts';

	let { ticket }: { ticket: SwissPassTicket } = $props();

	// The zones and the seller are organisation numbers; the table loads on
	// demand and the number shows on its own until it lands.
	const orgs = table(loadNovaOrgs);

	const orgName = (code: number | undefined) => novaOrgLabel(orgs.value, code);

	const data = $derived(ticket.ticketData);
	const tariff = $derived(data.tariff ?? {});
	const traveler = $derived(data.traveler);
	const sale = $derived(data.sale ?? {});
	const payment = $derived(data.payment);

	const PAYMENT_METHODS: Record<string, string> = {
		MC: 'Mastercard',
		VIS: 'Visa',
		TWI: 'Twint',
		PLU: 'Halbtax Plus',
		PCD: 'Postcard Debit',
		FAK: 'Invoice'
	};

	const JOURNEY_TYPES: Record<string, string> = {
		oneWay: 'One way',
		return: 'Return',
		twoWay: 'Two way'
	};

	const VALIDITY_TYPES: Record<string, string> = {
		spaceAndTime: 'For the route and time shown',
		validation: 'Must be stamped before travel'
	};

	const ROUTE_TYPES: Record<string, string> = {
		undefined: 'Not set',
		routeTicket: 'Route ticket',
		zoneTicket: 'Zone ticket'
	};

	const LANGUAGES: Record<string, string> = {
		DE: 'German',
		FR: 'French',
		IT: 'Italian',
		EN: 'English'
	};

	/** An enum in words, the name where it has none, nothing for unknown. */
	const words = (names: Record<string, string>, value: string | undefined) =>
		value && value !== 'unknown' ? (names[value] ?? value) : null;

	const classLabel = $derived(
		tariff.travelClass === 'first'
			? '1st class'
			: tariff.travelClass === 'second'
				? '2nd class'
				: tariff.travelClass
	);

	function birthday(): string | null {
		return traveler?.birthday ? (fmtZurich(traveler.birthday) ?? '').slice(0, 10) : null;
	}
</script>

<div class="sp">
	<header>
		<span class="product-sm">{tariff.product?.name ?? 'SwissPass ticket'}</span>
		{#if classLabel}<span class="chip">{classLabel}</span>{/if}
		{#if words(LANGUAGES, tariff.product?.language)}
			<span class="soft">{words(LANGUAGES, tariff.product?.language)}</span>
		{/if}
	</header>

	{#if data.extra?.specimen}<p class="flag">Specimen</p>{/if}

	{#if tariff.departureStation || tariff.arrivalStation}
		<RouteLine from={tariff.departureStation} to={tariff.arrivalStation} size="sm" />
	{/if}

	{#if tariff.zones?.length}
		<div class="zones">
			{#each tariff.zones as z, i (i)}
				<span class="zone">
					{z.allZones ? 'all zones' : `Zone ${z.zoneId}`}
					{#if orgName(z.zoneOrg)}<span class="zone-org">{orgName(z.zoneOrg)}</span>{/if}
				</span>
			{/each}
		</div>
	{/if}

	<dl class="fields">
		{#if tariff.route?.length}<dt>Route</dt>
			<dd>{tariff.route.join(' · ')}</dd>{/if}
		{#if tariff.validFrom}<dt>Valid from</dt>
			<dd>{fmtZurich(tariff.validFrom)}</dd>{/if}
		{#if tariff.validUntil}<dt>Valid until</dt>
			<dd>{fmtZurich(tariff.validUntil)}</dd>{/if}
		{#if tariff.returnValidFrom}<dt>Return from</dt>
			<dd>{fmtZurich(tariff.returnValidFrom)}</dd>{/if}
		{#if tariff.returnValidUntil}<dt>Return until</dt>
			<dd>{fmtZurich(tariff.returnValidUntil)}</dd>{/if}
		{#if words(JOURNEY_TYPES, tariff.journeyType)}<dt>Journey</dt>
			<dd>{words(JOURNEY_TYPES, tariff.journeyType)}</dd>{/if}
		{#if words(VALIDITY_TYPES, tariff.validityType)}<dt>Validity</dt>
			<dd>{words(VALIDITY_TYPES, tariff.validityType)}</dd>{/if}
		{#if words(ROUTE_TYPES, tariff.routeType)}<dt>Route type</dt>
			<dd>{words(ROUTE_TYPES, tariff.routeType)}</dd>{/if}
		{#if tariff.tariff}<dt>FQ code</dt>
			<dd><code>{tariff.tariff}</code></dd>{/if}
		{#if tariff.reducedTariff || tariff.nightSurcharge}<dt>Fare</dt>
			<dd>
				{[tariff.reducedTariff && 'Reduced', tariff.nightSurcharge && 'night supplement']
					.filter(Boolean)
					.join(', ')}
			</dd>{/if}
		{#each data.tariffs ?? [] as t, i (i)}
			<dt>Tariff</dt>
			<dd>{t.name ?? '–'}{t.passengerCount ? ` × ${t.passengerCount}` : ''}</dd>
		{/each}
		{#if tariff.productNumber}<dt>Product no.</dt>
			<dd><code>{tariff.productNumber}</code></dd>{/if}
		{#if payment?.price}<dt>Price</dt>
			<dd>
				{payment.price}
				{payment.currency ?? ''}
				{#if payment.paymentMethod}
					<span class="soft">via {PAYMENT_METHODS[payment.paymentMethod] ?? payment.paymentMethod}</span>
				{/if}
			</dd>{/if}
		{#if data.ticketId}<dt>Ticket ID</dt>
			<dd><code>{data.ticketId}</code></dd>{/if}
		{#if data.extra?.extra}<dt>Note</dt>
			<dd class="small">{data.extra.extra}</dd>{/if}
		{#if data.extra?.fallback}<dt>Fallback</dt>
			<dd>Set</dd>{/if}
	</dl>

	{#if data.transport?.length}
		<dl class="fields">
			{#each data.transport as tr, i (i)}
				<dt>Service</dt>
				<dd>
					{tr.journeyNumber ?? ''}{tr.carriage ? ` · carriage ${tr.carriage}` : ''}
					{tr.seats?.length ? ` · seat ${tr.seats.join(', ')}` : ''}
					{#if tr.type && tr.type !== 'unknown'}<span class="soft">({tr.type})</span>{/if}
				</dd>
			{/each}
		</dl>
	{/if}

	{#if traveler}
		<section class="divider">
			<h4 class="block-title">Traveler</h4>
			<dl class="fields">
				{#if traveler.forename || traveler.surname}
					<dt>Name</dt>
					<dd>{[traveler.forename, traveler.surname].filter(Boolean).join(' ')}</dd>
				{/if}
				{#if birthday()}<dt>Born</dt>
					<dd>{birthday()}</dd>{/if}
				{#if traveler.tariff}<dt>Type</dt>
					<dd>{traveler.tariff}</dd>{/if}
				{#if traveler.reduction}<dt>Reduction</dt>
					<dd>{traveler.reduction}</dd>{/if}
				{#if traveler.customerNumber}<dt>Customer no.</dt>
					<dd><code>{traveler.customerNumber}</code></dd>{/if}
				{#if traveler.swisspassId}<dt>SwissPass ID</dt>
					<dd><code>{traveler.swisspassId}</code></dd>{/if}
				{#if traveler.mobileNumber}<dt>Mobile</dt>
					<dd>{traveler.mobileNumber}</dd>{/if}
			</dl>
		</section>
	{/if}

	<dl class="fields divider">
		{#if orgName(sale.issuingOrg)}
			<dt>Issued by</dt>
			<dd>{orgName(sale.issuingOrg)} <span class="soft">(org {sale.issuingOrg})</span></dd>
		{:else if sale.issuingOrg}
			<dt>Issuing org</dt>
			<dd>{sale.issuingOrg}</dd>
		{/if}
		{#if sale.sellingTime}<dt>Sold</dt>
			<dd>{fmtZurich(sale.sellingTime)}</dd>{/if}
		{#if sale.salePoint}<dt>Sale point</dt>
			<dd><code>{sale.salePoint}</code></dd>{/if}
		{#if words(LANGUAGES, sale.language)}<dt>Sale language</dt>
			<dd>{words(LANGUAGES, sale.language)}</dd>{/if}
		{#if ticket.keyMeta?.rics || ticket.keyMeta?.keyId}<dt>Signing key</dt>
			<dd>
				{[ticket.keyMeta.rics && `RICS ${ticket.keyMeta.rics}`, ticket.keyMeta.keyId && `key ${ticket.keyMeta.keyId}`]
					.filter(Boolean)
					.join(', ')}
			</dd>{/if}
		{#if ticket.metadata?.version !== undefined}<dt>Format version</dt>
			<dd>{ticket.metadata.version}</dd>{/if}
	</dl>
</div>

<style>
	.sp {
		display: flex;
		flex-direction: column;
		gap: 0.7rem;
	}
	header {
		display: flex;
		align-items: baseline;
		gap: 0.6rem;
		flex-wrap: wrap;
	}
	.product-sm {
		font-weight: 600;
		font-size: 1.05rem;
	}
	.chip {
		color: var(--rail-blue);
	}
	.zones {
		display: flex;
		flex-wrap: wrap;
		gap: 0.3rem;
	}
	.zone {
		font-size: 0.8rem;
		padding: 0.15rem 0.55rem;
		border: 1px solid var(--paper-edge);
		border-radius: 999px;
	}
	.zone-org {
		color: var(--ink-soft);
		margin-left: 0.3rem;
		font-size: 0.72rem;
	}
	.flag {
		margin: 0;
		font-size: 0.85rem;
		font-weight: 600;
		color: var(--signal-red);
	}
	.small {
		font-size: 0.8rem;
	}
	/* The only block heading here that wants air under it. */
	h4 {
		margin: 0 0 0.3rem;
	}
</style>
