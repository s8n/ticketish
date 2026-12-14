<script lang="ts">
	// SPDX-FileCopyrightText: 2026 ave
	// SPDX-License-Identifier: MIT OR EUPL-1.2

	/**
	 * The rows of a VDV spatial validity element, for the VDV barcode and for
	 * DB's 0080VU record: whose area it is, then what the area is. It renders
	 * dt and dd pairs for the caller's dl.
	 */
	import { spatialRows, type VdvSpatialValidity } from '../tickets/vdv/spatial.ts';

	let {
		spatial,
		productOrgId,
		orgLabel,
		label = 'Organisation',
		indent = false
	}: {
		spatial: VdvSpatialValidity;
		/** The product's organisation, which an organisation ID of 0 stands for. */
		productOrgId: number;
		orgLabel: (code: number) => string;
		/** The first row's label. */
		label?: string;
		/** Indent the area rows under the first, for a list that holds other rows too. */
		indent?: boolean;
	} = $props();
</script>

<dt>{label}</dt>
<dd>
	{orgLabel(spatial.orgId || productOrgId)}
	{#if !spatial.orgId}<span class="soft">the product's own</span>{/if}
</dd>
{#each spatialRows(spatial, productOrgId) as row, ri (ri)}
	<dt class:sub={indent}>{row.label}</dt>
	<dd>{row.value}</dd>
{/each}

<style>
	.soft {
		color: var(--ink-soft);
		font-size: 0.82rem;
	}
	.sub {
		padding-left: 0.8rem;
	}
</style>
