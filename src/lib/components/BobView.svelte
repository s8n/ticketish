<script lang="ts">
	// SPDX-FileCopyrightText: 2026 ave
	// SPDX-License-Identifier: MIT OR EUPL-1.2

	/**
	 * A BoB ticket, one block per claim set plus the two signature layers.
	 *
	 * The rotating device signature gets its own line rather than being folded
	 * in with the issuer's. It is the field that explains why a saved copy of
	 * one of these stops working, so it is worth showing rather than hiding as
	 * a detail of the envelope, and its absence is worth saying too.
	 */
	import {
		describeDuration,
		type BobFare,
		type BobPassengers,
		type BobTicket
	} from '../tickets/bob/bob.ts';
	import { bobParticipantLabel } from '../tickets/bob/participants.ts';
	import { fmtStamp } from '../tickets/format.ts';
	import { hex } from '../tickets/bytes.ts';

	let { ticket }: { ticket: BobTicket } = $props();

	/** BoB stamps are UTC where they say so, and read in Swedish time. */
	const stamp = (value: string | null) => fmtStamp(value, 'Europe/Stockholm');

	/** A participant id with its name, where the register has one. */
	const participant = (id: string | null) => (id ? bobParticipantLabel(id) : null);

	/** MTS3's three version counters, in the order the spec lists them. */
	const VERSION_NAMES: [key: string, name: string][] = [
		['c_vn', 'name space'],
		['c_vm', 'macros'],
		['c_vt', 'TICKLE']
	];
	const versionText = (versions: Record<string, string>) => {
		const known = VERSION_NAMES.filter(([k]) => versions[k] !== undefined).map(
			([k, name]) => `${name} ${versions[k]}`
		);
		const other = Object.entries(versions)
			.filter(([k]) => !VERSION_NAMES.some(([known]) => known === k))
			.map(([k, v]) => `${k} ${v}`);
		return [...known, ...other].join(', ') || null;
	};

	/** A JWK by its key type and curve, the parts a reader can place. */
	const keyText = (key: Record<string, string>) =>
		[key.kty, key.crv].filter(Boolean).join(' ') || 'present';

	const passengerText = (p: BobPassengers) => {
		const head = [p.count, p.category].filter(Boolean).join(' × ');
		const rest = [
			p.travelClass && `class ${p.travelClass}`,
			p.travellerNames.length ? p.travellerNames.join(', ') : null,
			p.travellerIds.length ? `ids ${p.travellerIds.join(', ')}` : null,
			p.seats.length ? `seats ${p.seats.join(', ')}` : null
		].filter(Boolean);
		return [head, ...rest].filter(Boolean).join(', ') || null;
	};

	/**
	 * An amount with a fraction in it is a price in currency units, so one
	 * decimal place gets a second: 39.9 SEK reads as 39.90 SEK. Whole numbers
	 * and longer fractions are left as the issuer wrote them, since MTS3 does
	 * not say whether an integer amount is in kronor or öre.
	 */
	const amountText = (amount: string | null) =>
		amount && /^-?\d+\.\d$/.test(amount) ? `${amount}0` : amount;

	const fareText = (f: BobFare) => {
		const price = [amountText(f.amount), f.currency].filter(Boolean).join(' ');
		return [price, f.vat !== null ? `VAT ${f.vat}` : null].filter(Boolean).join(', ') || '–';
	};

	/** A claim key the parser has no field for, as text, bytes as hex. */
	const otherText = (value: unknown): string => {
		if (typeof value === 'string') return value;
		if (value instanceof Uint8Array) return hex(value);
		return JSON.stringify(value, (_, v) =>
			v instanceof Uint8Array ? hex(v) : typeof v === 'bigint' ? String(v) : v
		);
	};
</script>

<div class="bob">
	{#each ticket.claims as claim, i (i)}
		<section class="claim">
			<header>
				<span class="product">Ticket</span>
				{#if claim.ticketId}<span class="tid">{claim.ticketId}</span>{/if}
			</header>

			<dl class="fields">
				{#if claim.condition?.validFrom || claim.condition?.validUntil}
					<dt>Valid</dt>
					<dd>{stamp(claim.condition.validFrom)} – {stamp(claim.condition.validUntil)}</dd>
				{/if}
				{#if claim.validFrom}
					<dt>Validity starts</dt>
					<dd>{stamp(claim.validFrom)}</dd>
				{/if}
				{#if claim.relativeValidity}
					<dt>Valid for</dt>
					<dd>{describeDuration(claim.relativeValidity)}</dd>
				{/if}
				{#if claim.activatedAt}
					<dt>Activated</dt>
					<dd>{stamp(claim.activatedAt)}</dd>
				{/if}
				{#if claim.issuedAt}
					<dt>Issued</dt>
					<dd>{stamp(claim.issuedAt)}</dd>
				{/if}
				{#each claim.passengers as p, j (j)}
					{@const text = passengerText(p)}
					{#if text}
						<dt>Travellers</dt>
						<dd>{text}</dd>
					{/if}
				{/each}
				{#if claim.fare}
					<dt>Fare</dt>
					<dd>{fareText(claim.fare)}</dd>
				{/if}
				{#if claim.productIds.length}
					<dt>Products</dt>
					<dd class="mono">{claim.productIds.join(', ')}</dd>
				{/if}
				{#if claim.travellerId}
					<dt>Traveller ID</dt>
					<dd class="mono">{claim.travellerId}</dd>
				{/if}
				{#if claim.language}
					<dt>Language</dt>
					<dd>{claim.language}</dd>
				{/if}
				{#if claim.condition?.names.length}
					<dt>Conditions</dt>
					<dd>{claim.condition.names.join(', ')}</dd>
				{/if}
				<dt>Issued by</dt>
				<dd>{bobParticipantLabel(claim.participantId)}</dd>
				{#if versionText(claim.definitionVersions)}
					<dt>Definitions</dt>
					<dd>{versionText(claim.definitionVersions)}</dd>
				{/if}
				{#each Object.entries(claim.other) as [key, value] (key)}
					<dt class="mono">{key}</dt>
					<dd class="mono">{otherText(value)}</dd>
				{/each}
			</dl>

			{#if claim.condition}
				<p class="tc">
					<span class="tc-label">Travel condition</span>
					<code>{claim.condition.raw}</code>
				</p>
			{/if}
		</section>
	{/each}

	<dl class="fields sig">
		<dt>Issuer signature</dt>
		<dd>
			{ticket.issuer.algorithm ?? '–'}, expires {stamp(ticket.issuer.expires)}
		</dd>
		{#if ticket.issuer.notBefore}
			<dt>Not before</dt>
			<dd>{stamp(ticket.issuer.notBefore)}</dd>
		{/if}
		{#if ticket.issuer.issuerId}
			<dt>Signed by</dt>
			<dd>{participant(ticket.issuer.issuerId)}</dd>
		{/if}
		{#if ticket.issuer.keyId}
			<dt>Issuer key</dt>
			<dd class="mono">{ticket.issuer.keyId}</dd>
		{/if}
		{#if ticket.issuer.tokenPublicKey}
			<dt>Token key</dt>
			<dd>{keyText(ticket.issuer.tokenPublicKey)}, a token signature is needed as well</dd>
		{/if}
		{#if ticket.issuer.deviceSignatureProvider}
			<dt>Device signer</dt>
			<dd>{participant(ticket.issuer.deviceSignatureProvider)}</dd>
		{/if}
		{#if ticket.issuer.deviceSignatureId}
			<dt>Bound to device</dt>
			<dd class="mono">{ticket.issuer.deviceSignatureId}</dd>
		{/if}
		<dt>Format</dt>
		<dd>MTS1 {ticket.containerVersion}{#if ticket.issuer.miv}.{ticket.issuer.miv}{/if}</dd>
		<dt>Device signature</dt>
		{#if ticket.device}
			<dd>
				{ticket.device.algorithm ?? '–'}, stamped {stamp(ticket.device.signedAt)}
			</dd>
			{#if ticket.device.deviceId}
				<dt>Device</dt>
				<dd class="mono">{ticket.device.deviceId}</dd>
			{/if}
			{#if ticket.device.keyId}
				<dt>Device key</dt>
				<dd class="mono">{ticket.device.keyId}</dd>
			{/if}
			{#if ticket.device.appId}
				<dt>App</dt>
				<dd>{participant(ticket.device.appId)}</dd>
			{/if}
			{#if ticket.device.userAgent}
				<dt>User agent</dt>
				<dd class="mono">{ticket.device.userAgent}</dd>
			{/if}
			{#if ticket.device.location}
				<dt>Location</dt>
				<dd class="mono">{ticket.device.location}</dd>
			{/if}
			{#if ticket.device.proximity}
				<dt>Proximity</dt>
				<dd class="mono">{ticket.device.proximity}</dd>
			{/if}
		{:else}
			<dd>None, the issuer signature is the outer layer</dd>
		{/if}
	</dl>
</div>

<style>
	.bob {
		display: flex;
		flex-direction: column;
		gap: 0.9rem;
	}
	.claim {
		display: flex;
		flex-direction: column;
		gap: 0.6rem;
	}
	header {
		display: flex;
		gap: 0.6rem;
		align-items: baseline;
		flex-wrap: wrap;
	}
	.product {
		font-weight: 600;
	}
	.tid {
		font-family: var(--font-mono);
		font-size: 0.82rem;
		color: var(--ink-soft);
	}
	.tc {
		margin: 0;
		display: flex;
		flex-direction: column;
		gap: 0.2rem;
	}
	.tc-label {
		font-size: 0.72rem;
		color: var(--ink-soft);
	}
	.tc code {
		font-size: 0.75rem;
		word-break: break-all;
		color: var(--ink-soft);
	}
	.mono {
		font-family: var(--font-mono);
		font-size: 0.82rem;
		word-break: break-all;
	}
	.sig {
		border-top: 1px dotted var(--paper-edge);
		padding-top: 0.7rem;
	}
</style>
