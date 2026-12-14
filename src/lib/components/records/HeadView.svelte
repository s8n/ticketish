<script lang="ts">
	// SPDX-FileCopyrightText: 2026 ave
	// SPDX-License-Identifier: MIT OR EUPL-1.2

	import { headIssuedLocal, type HeadData } from '../../tickets/records/uhead.ts';
	import { loadIssuerNames, ricsName } from '../../tickets/uic/rics.ts';
	import { fmtDate } from '../../tickets/format.ts';
	import { table } from '../table.svelte.ts';

	let { data }: { data: HeadData } = $props();

	// The distributor is a company code, so it gets the same tables the card
	// header resolves its issuer against; the code shows until they land.
	const issuerNames = table(loadIssuerNames);

	const issued = $derived(headIssuedLocal(data));
</script>

<dl class="fields">
	<dt>Ticket ID</dt>
	<dd><code>{data.ticketId}</code></dd>
	<dt>Distributor</dt>
	<dd>{ricsName(data.distributingRics, issuerNames.value) ?? `RICS ${data.distributingRics}`}</dd>
	<dt>Issued</dt>
	<dd>
		{fmtDate(issued?.local)}
		{#if issued}<span class="soft">{issued.zone ?? 'zone not stated'}</span>{/if}
	</dd>
	<dt>Language</dt>
	<dd>{data.language}{data.secondLanguage ? ` / ${data.secondLanguage}` : ''}</dd>
	{#if data.flags.internationalTicket}<dt>Scope</dt>
		<dd>International</dd>{/if}
	{#if data.flags.specimen && data.specimenSuspect}
		<dt>Note</dt>
		<dd>
			Specimen flag is set, but this issuer is known to misuse the flags field on genuine
			tickets - likely not a specimen.
		</dd>
	{:else if data.flags.specimen}<dt>Note</dt>
		<dd>Specimen ticket</dd>{/if}
</dl>

<style>
	.soft {
		color: var(--ink-soft);
		font-size: 0.8rem;
	}
</style>
