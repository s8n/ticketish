<script lang="ts">
	// SPDX-FileCopyrightText: 2026 ave
	// SPDX-License-Identifier: MIT OR EUPL-1.2

	import {
		VDV_NO_LOCATION,
		vdvIdentificationTypeName,
		vdvLocationTypeName,
		vdvPassengerTypeName,
		vdvPaymentTypeName,
		vdvServiceClassName,
		vdvTerminalTypeName,
		vdvTransportCategoryName,
		type VdvBarcode,
		type VdvPassenger
	} from '../tickets/vdv/vdv.ts';
	import { fmtDate, fmtPrice } from '../tickets/format.ts';
	import { loadVdvProducts, vdvProductName } from '../tickets/vdv/products.ts';
	import { loadVdvOrgs, vdvOrgLabel, vdvOrgName } from '../tickets/vdv/orgs.ts';
	import { spatialRows } from '../tickets/vdv/spatial.ts';
	import { table } from './table.svelte.ts';

	let { barcode }: { barcode: VdvBarcode } = $props();

	// Both tables load on demand, so only VDV tickets pay for them.
	const products = table(loadVdvProducts);
	const orgs = table(loadVdvOrgs);

	const productName = (orgId: number, number: number) =>
		vdvProductName(products.value, orgId, number);
	const orgLabel = (code: number | undefined | null) => vdvOrgLabel(orgs.value, code);
</script>

{#snippet coded(name: string | undefined, code: number)}
	{#if name}{name} <span class="soft">{code}</span>{:else}{code}{/if}
{/snippet}

{#snippet passengerRows(p: VdvPassenger)}
	{#if p.forename || p.surname}
		<dt>Name</dt>
		<dd>
			{[p.forename, p.surname].filter(Boolean).join(' ')}
			{#if p.abbreviated}<span class="soft">abbreviated on the ticket</span>{/if}
		</dd>
	{/if}
	{#if p.dateOfBirth}
		<dt>Born</dt>
		<dd>{fmtDate(p.dateOfBirth)}</dd>
	{/if}
	{#if p.gender}
		<dt>Gender</dt>
		<dd>{p.gender}</dd>
	{/if}
{/snippet}

<div class="vdv">
	{#if barcode.error}
		<p class="error">{barcode.error}</p>
	{/if}

	{#each barcode.tickets as t, i (i)}
		<section class="ticket-data">
			<header>
				<span class="product">
					{productName(t.productOrgId, t.productNumber) ?? `Product ${t.productNumber}`}
				</span>
				<span class="soft">
					{orgLabel(t.productOrgId)}{#if productName(t.productOrgId, t.productNumber)} · product {t.productNumber}{/if}
				</span>
			</header>
			<dl class="fields">
				<dt>Valid from</dt>
				<dd>{fmtDate(t.validityStart)}</dd>
				<dt>Valid until</dt>
				<dd>{fmtDate(t.validityEnd)}</dd>
				<dt>Ticket ID</dt>
				<dd><code>{t.ticketId}</code> <span class="soft">{orgLabel(t.ticketOrgId)}</span></dd>
				<dt>Sold</dt>
				<dd>
					{#if t.transactionTime}{fmtDate(t.transactionTime)}{/if}
					<span class="soft">via {orgLabel(t.kvpOrgId)}</span>
				</dd>
				<dt>Terminal</dt>
				<dd>
					{@render coded(vdvTerminalTypeName(t.terminalType), t.terminalType)} · no. {t.terminalNumber}
					<span class="soft">{orgLabel(t.terminalOwnerId)}</span>
				</dd>
				{#if t.locationType !== VDV_NO_LOCATION && (t.locationNumber || t.locationOrgId)}
					<dt>Sale location</dt>
					<dd>
						{t.locationNumber}
						<span class="soft">
							{vdvLocationTypeName(t.locationType) ?? `location type ${t.locationType}`} ·
							{orgLabel(t.locationOrgId)}
						</span>
					</dd>
				{/if}
				<dt>SAM</dt>
				<dd><code>{t.samId}</code> <span class="soft">v{t.samVersion}</span></dd>
				<dt>SAM sequence</dt>
				<dd><code>{t.samSequenceNumber1}</code> · <code>{t.samSequenceNumber2}</code></dd>
				<dt>Spec version</dt>
				<dd>{t.version}</dd>
			</dl>

			{#each t.productData as el, ei (ei)}
				{#if el.passenger}
					{@const p = el.passenger}
					<div class="element">
						<span class="element-name">Passenger</span>
						<dl class="fields">
							{@render passengerRows(p)}
						</dl>
					</div>
				{:else if el.rmvProduct}
					{@const r = el.rmvProduct}
					<div class="element">
						<span class="element-name">{el.name}</span>
						<dl class="fields">
							<dt>From</dt>
							<dd>{r.startTariffPoint}</dd>
							<dt>To</dt>
							<dd>{r.endTariffPoint}</dd>
							<dt>Price</dt>
							<dd>{fmtPrice(r.price)}</dd>
							{#if r.vatRate}
								<dt>VAT</dt>
								<dd>{r.vatRate.toLocaleString('de-DE')} %</dd>
							{/if}
							{#if r.priceLevel}
								<dt>Price level</dt>
								<dd>{r.priceLevel}</dd>
							{/if}
							{#if r.passenger}{@render passengerRows(r.passenger)}{/if}
						</dl>
					</div>
				{:else if el.rmvPrivate}
					{@const r = el.rmvPrivate}
					<div class="element">
						<span class="element-name">{el.name}</span>
						<dl class="fields">
							<dt>Operator</dt>
							<dd>{r.operator || '–'} <span class="soft">{orgLabel(r.orgId)}</span></dd>
							{#if r.restHex}
								<dt>Data</dt>
								<dd><code class="text">{r.restHex}</code></dd>
							{/if}
						</dl>
					</div>
				{:else if el.spatial}
					{@const sv = el.spatial}
					<div class="element">
						<span class="element-name">{el.name}</span>
						<dl class="fields">
							<dt>Organisation</dt>
							<dd>
								{orgLabel(sv.orgId || t.productOrgId)}
								{#if !sv.orgId}<span class="soft">the product's own</span>{/if}
							</dd>
							{#each spatialRows(sv, t.productOrgId) as row, ri (ri)}
								<dt>{row.label}</dt>
								<dd>{row.value}</dd>
							{/each}
						</dl>
					</div>
				{:else if el.medium}
					{@const m = el.medium}
					<div class="element">
						<span class="element-name">{el.name}</span>
						<dl class="fields">
							<dt>Type</dt>
							<dd>
								{vdvIdentificationTypeName(m.type) ?? 'unknown'} <span class="soft">{m.type}</span>
							</dd>
							{#if m.number}
								<dt>Number</dt>
								<dd><code class="text">{m.number}</code></dd>
							{/if}
						</dl>
					</div>
				{:else if el.line}
					{@const l = el.line}
					<div class="element">
						<span class="element-name">{el.name}</span>
						<dl class="fields">
							<dt>Line</dt>
							<dd>{l.lineNumber}</dd>
							<dt>Destination stop</dt>
							<dd>{l.destinationStop}</dd>
							<dt>Operator</dt>
							<dd>{orgLabel(l.dlOrgId)}</dd>
							<dt>Product owner</dt>
							<dd>{orgLabel(l.pvOrgId)}</dd>
						</dl>
					</div>
				{:else if el.lineTrip}
					{@const l = el.lineTrip}
					<div class="element">
						<span class="element-name">{el.name}</span>
						<dl class="fields">
							<dt>Line</dt>
							<dd>{l.lineNumber}</dd>
							<dt>Trip</dt>
							<dd>{l.tripNumber}</dd>
							<dt>Operator</dt>
							<dd>{orgLabel(l.dlOrgId)}</dd>
						</dl>
					</div>
				{:else if el.basic}
					{@const b = el.basic}
					<!-- a code of 0 is "not specified" in each of these tables -->
					<div class="element">
						<span class="element-name">{el.name}</span>
						<dl class="fields">
							{#if b.price !== null}
								<dt>Price</dt>
								<dd>{fmtPrice(b.price)}</dd>
							{/if}
							{#if b.vatRate}
								<dt>VAT</dt>
								<dd>{b.vatRate.toLocaleString('de-DE')} %</dd>
							{/if}
							{#if b.priceLevel}
								<dt>Price level</dt>
								<dd>{b.priceLevel}</dd>
							{/if}
							{#if b.paymentType}
								<dt>Paid by</dt>
								<dd>{@render coded(vdvPaymentTypeName(b.paymentType), b.paymentType)}</dd>
							{/if}
							{#if b.passengerType}
								<dt>Passenger type</dt>
								<dd>{@render coded(vdvPassengerTypeName(b.passengerType), b.passengerType)}</dd>
							{/if}
							{#if b.coTravellers.length}
								<dt>Travellers</dt>
								<dd>
									{#each b.coTravellers as c, ci (ci)}
										{#if ci}, {/if}{c.count} ×
										{vdvPassengerTypeName(c.passengerType) ?? `passenger type ${c.passengerType}`}
									{/each}
								</dd>
							{/if}
							{#if b.serviceClass}
								<dt>Class</dt>
								<dd>{@render coded(vdvServiceClassName(b.serviceClass), b.serviceClass)}</dd>
							{/if}
							{#if b.transportCategory}
								<dt>Transport category</dt>
								<dd>
									{@render coded(vdvTransportCategoryName(b.transportCategory), b.transportCategory)}
								</dd>
							{/if}
							{#if b.internalProductNumber}
								<dt>Internal product</dt>
								<dd><code>{b.internalProductNumber}</code></dd>
							{/if}
						</dl>
					</div>
				{:else if el.text}
					<div class="element">
						<span class="element-name">{el.name}</span>
						<code class="text">{el.text}</code>
					</div>
				{:else}
					<details class="element">
						<summary>{el.name} <span class="soft">({el.hex.length / 2} bytes)</span></summary>
						<code class="hex-block readout">{el.hex}</code>
					</details>
				{/if}
			{/each}

			{#if t.productTransactionHex}
				<details class="element">
					<summary>
						Product transaction data <span class="soft">({t.productTransactionHex.length / 2} bytes)</span>
					</summary>
					<code class="hex-block readout">{t.productTransactionHex}</code>
				</details>
			{/if}
		</section>
	{/each}

	<dl class="fields divider">
		{#if barcode.certificateHolder}
			<dt>Signed by</dt>
			<dd>{barcode.certificateHolder}</dd>
		{/if}
		{#if barcode.caReference}
			<dt>CA</dt>
			<dd><code>{barcode.caReference}</code></dd>
		{/if}
		{#if barcode.container === 'motics'}
			<dt>Container</dt>
			<dd>MOTICS copy protection{barcode.containerIdentifier ? ` (${barcode.containerIdentifier})` : ''}</dd>
		{/if}
	</dl>
	{#if barcode.payloadHex}
		<details class="element">
			<summary>Recovered ticket <span class="soft">({barcode.payloadHex.length / 2} bytes)</span></summary>
			<code class="hex-block readout">{barcode.payloadHex}</code>
		</details>
	{/if}
	{#if orgs.value && !vdvOrgName(orgs.value, barcode.tickets[0]?.productOrgId)}
		<p class="note">This organisation is not in our list; numeric IDs are shown as-is.</p>
	{/if}
</div>

<style>
	.vdv {
		display: flex;
		flex-direction: column;
		gap: 0.7rem;
	}
	.error {
		margin: 0;
		font-size: 0.85rem;
		color: var(--signal-red);
	}
	.ticket-data {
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
	.element {
		border-top: 1px dotted var(--paper-edge);
		padding-top: 0.4rem;
	}
	.element-name,
	summary {
		font-family: var(--font-display);
		text-transform: uppercase;
		letter-spacing: 0.08em;
		font-size: 0.74rem;
		color: var(--ink-soft);
		cursor: default;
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
