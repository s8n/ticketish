<script lang="ts">
	// SPDX-FileCopyrightText: 2026 ave
	// SPDX-License-Identifier: MIT OR EUPL-1.2

	import type { DbVuData } from '../../tickets/records/dbvu.ts';
	import { fmtDate, fmtPrice } from '../../tickets/format.ts';
	import { loadVdvProducts, vdvProductName } from '../../tickets/vdv/products.ts';
	import { loadVdvOrgs, vdvOrgLabel } from '../../tickets/vdv/orgs.ts';
	import { spatialRows } from '../../tickets/vdv/spatial.ts';
	import { table } from '../table.svelte.ts';

	let { data }: { data: DbVuData } = $props();

	// Both tables load on demand, so only tickets with this record pay for them.
	const products = table(loadVdvProducts);
	const orgs = table(loadVdvOrgs);

	const orgLabel = (code: number) => vdvOrgLabel(orgs.value, code);
	const tagName = (tag: number) =>
		tag === 0xdc
			? 'Spatial validity'
			: tag === 0xd9
				? 'Alternative spatial validity'
				: `Element 0x${tag.toString(16)}`;
</script>

<div class="vu">
	<p class="head">
		Verbund products (VDV-KA) · {data.travellerCount} traveler{data.travellerCount === 1 ? '' : 's'}
	</p>
	{#each data.products as p, i (i)}
		{@const name = vdvProductName(products.value, p.pvOrgId, p.productNumber)}
		<dl class="fields">
			<dt>Product</dt>
			<dd>
				{name ?? `#${p.productNumber}`}
				<span class="soft">{#if name}product {p.productNumber} · {/if}{orgLabel(p.pvOrgId)}</span>
			</dd>
			<dt>Sold by</dt>
			<dd>{orgLabel(p.kvpOrgId)}</dd>
			<dt>Valid</dt>
			<dd>{fmtDate(p.validFrom)} – {fmtDate(p.validTo)}</dd>
			{#if p.price !== null}<dt>Price</dt>
				<dd>{fmtPrice(p.price)}</dd>{/if}
			<dt>Authorization</dt>
			<dd><code>{p.authorizationNumber}</code></dd>
			{#if p.sequenceNumber !== null}
				<dt>Sequence number</dt>
				<dd><code>{p.sequenceNumber}</code></dd>
			{/if}
			{#each p.elements as el, ei (ei)}
				{#if el.spatial}
					{@const sv = el.spatial}
					<dt>{tagName(el.tag)}</dt>
					<dd>
						{orgLabel(sv.orgId || p.pvOrgId)}
						{#if !sv.orgId}<span class="soft">the product's own</span>{/if}
					</dd>
					{#each spatialRows(sv, p.pvOrgId) as row, ri (ri)}
						<dt class="sub">{row.label}</dt>
						<dd>{row.value}</dd>
					{/each}
				{:else}
					<dt>{tagName(el.tag)}</dt>
					<dd><code class="hex">{el.hex}</code></dd>
				{/if}
			{:else}
				{#if p.dataHex}
					<dt>Product data</dt>
					<dd><code class="hex">{p.dataHex}</code></dd>
				{/if}
			{/each}
		</dl>
	{/each}
</div>

<style>
	.vu {
		display: flex;
		flex-direction: column;
		gap: 0.6rem;
	}
	.head {
		margin: 0;
		font-size: 0.85rem;
		color: var(--ink-soft);
	}
	.soft {
		color: var(--ink-soft);
		font-size: 0.82rem;
	}
	.sub {
		padding-left: 0.8rem;
	}
	.hex {
		word-break: break-all;
	}
</style>
