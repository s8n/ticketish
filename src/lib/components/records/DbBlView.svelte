<script lang="ts">
	// SPDX-FileCopyrightText: 2026 ave
	// SPDX-License-Identifier: MIT OR EUPL-1.2

	import type { DbBlData } from '../../tickets/records/dbbl.ts';
	import { fmtDate } from '../../tickets/format.ts';
	import RouteLine from '../RouteLine.svelte';

	let { data }: { data: DbBlData } = $props();

	// The S-blocks usually print the station names themselves. S035/S036 are
	// DB's own station numbers, which the UIC table does not name, so where
	// the names are missing the route shows the numbers.
	const ibnr = (n: number | null) => (n !== null ? `IBNR ${n}` : null);
	const from = $derived(data.fromStationName ?? ibnr(data.fromStationIbnr));
	const to = $derived(data.toStationName ?? ibnr(data.toStationIbnr));

	// What kitinerary knows of the S-fields this view does not lay out itself;
	// the ones it marks as a guess are marked here too.
	const BLOCK_LABELS: Record<string, string> = {
		S019: 'Rail&Fly',
		S020: 'Rail&Fly',
		S041: 'Number of tickets (probably)'
	};

	const passengers = $derived(
		[
			data.numAdults ? `${data.numAdults} adult${data.numAdults > 1 ? 's' : ''}` : null,
			data.numChildren ? `${data.numChildren} child${data.numChildren > 1 ? 'ren' : ''}` : null,
			data.numBahncards ? `${data.numBahncards}× ${data.bahncardType ?? 'BahnCard'}` : null
		]
			.filter(Boolean)
			.join(', ')
	);
</script>

<div class="bl">
	{#if from || to}
		<RouteLine {from} {to} />
	{/if}
	<dl class="fields">
		{#if data.product}<dt>Product</dt>
			<dd>{data.product}</dd>{/if}
		{#if data.fromStationIbnr !== null || data.toStationIbnr !== null}
			<dt>IBNR</dt>
			<dd>{data.fromStationIbnr ?? '–'} → {data.toStationIbnr ?? '–'}</dd>
		{/if}
		<!--
			DB's product classes A, B and C, as kitinerary's vendor0080block.cpp
			names S002 (0 is C, 1 is B, 2 is A), S003 and S004. Which trains each
			letter covers is not written down there, so only the letter is shown.
		-->
		{#if data.serviceClass}<dt>Class</dt>
			<dd>{data.serviceClass === 'first' ? '1st class' : '2nd class'}</dd>{/if}
		{#if data.productClass}<dt>Product class</dt>
			<dd>{data.productClass}</dd>{/if}
		{#if data.outboundProductClass}<dt>Outbound class</dt>
			<dd>{data.outboundProductClass}</dd>{/if}
		{#if data.returnProductClass}<dt>Return class</dt>
			<dd>{data.returnProductClass}</dd>{/if}
		{#if data.validityStart || data.validityEnd}
			<dt>Valid</dt>
			<dd>{fmtDate(data.validityStart)} – {fmtDate(data.validityEnd)}</dd>
		{/if}
		{#if data.route}<dt>Via</dt>
			<dd class="small">{data.route}</dd>{/if}
		{#if data.travellerFullName || data.travellerForename}
			<dt>Traveler</dt>
			<dd>{data.travellerFullName ?? `${data.travellerForename} ${data.travellerSurname ?? ''}`}</dd>
		{/if}
		{#if passengers}<dt>Passengers</dt>
			<dd>{passengers}</dd>{/if}
		<!-- kitinerary's vendor0080block.cpp marks S040 with a question mark -->
		{#if data.numTravellers}<dt>Persons</dt>
			<dd>{data.numTravellers} <span class="soft">probably, S040</span></dd>{/if}
		{#if data.priceLevel}<dt>Fare</dt>
			<dd>{data.priceLevel}</dd>{/if}
		{#if data.paymentCard}<dt>ID number</dt>
			<dd><code>{data.paymentCard}</code> <span class="soft">S027, no longer used</span></dd>{/if}
		{#each data.certs as cert, i (i)}
			<dt>{data.certs.length > 1 ? `Ride ${i + 1}` : 'Ride'}</dt>
			<dd>
				{fmtDate(cert.validFrom)}{cert.validTo !== cert.validFrom ? ` – ${fmtDate(cert.validTo)}` : ''}
				{#if cert.serial}<span class="soft">serial</span> <code>{cert.serial}</code>{/if}
			</dd>
		{/each}
		{#if data.returnFromStationName}
			<dt>Return</dt>
			<dd>{data.returnFromStationName} → {data.returnToStationName ?? '–'}</dd>
		{/if}
	</dl>
	{#if Object.keys(data.blocks).length}
		<details>
			<summary>Other S-blocks ({Object.keys(data.blocks).length})</summary>
			<dl class="fields mono">
				{#each Object.entries(data.blocks) as [k, v] (k)}
					<dt>{k}{#if BLOCK_LABELS[k]}<span class="soft"> {BLOCK_LABELS[k]}</span>{/if}</dt>
					<dd>{v}</dd>
				{/each}
			</dl>
		</details>
	{/if}
</div>

<style>
	.bl {
		display: flex;
		flex-direction: column;
		gap: 0.6rem;
	}
	.soft {
		color: var(--ink-soft);
		font-size: 0.8rem;
	}
	dd.small {
		font-size: 0.8rem;
	}
	.mono {
		font-family: var(--font-mono);
		font-size: 0.78rem;
		margin-top: 0.3rem;
	}
	summary {
		cursor: pointer;
		font-size: 0.82rem;
		color: var(--ink-soft);
	}
</style>
