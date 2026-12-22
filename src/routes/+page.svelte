<script lang="ts">
	// SPDX-FileCopyrightText: 2026 ave
	// SPDX-License-Identifier: MIT OR EUPL-1.2

	import DropZone from '$lib/components/DropZone.svelte';
	import CameraScanner from '$lib/components/CameraScanner.svelte';
	import RawInput from '$lib/components/RawInput.svelte';
	import TicketCard from '$lib/components/TicketCard.svelte';
	import { store } from '../lib/state/tickets.svelte.ts';
	import { errorMessage, makeTicket } from '../lib/tickets/parse.ts';
	import { pickTagline } from '../lib/taglines.ts';
	import { version } from '$app/environment';
	import { updates } from '../lib/state/updates.svelte.ts';
	import { onMount } from 'svelte';

	// once per load: the page renders in the browser, so there is no prerendered
	// line for this to disagree with
	const tagline = pickTagline();

	let busy = $state(false);
	let cameraOpen = $state(false);
	let rawOpen = $state(false);
	const cameraSupported =
		typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;

	const SAMPLES = [
		{ file: 'muster-super-sparpreis.bin', name: 'Muster Super Sparpreis (with Zugbindung)' },
		{ file: 'muster-quer-durchs-land.bin', name: 'Muster Quer-durchs-Land-Ticket' }
	];

	async function loadSamples(files?: { file: string; name: string }[]) {
		for (const s of files ?? SAMPLES) {
			try {
				const res = await fetch(`/samples/${s.file}`);
				if (!res.ok) continue;
				const bytes = new Uint8Array(await res.arrayBuffer());
				store.add(makeTicket(bytes, { kind: 'raw', fileName: s.name }));
			} catch (e) {
				store.addErrors([`${s.name}: ${errorMessage(e)}`]);
			}
		}
	}

	onMount(() => {
		const sample = new URLSearchParams(location.search).get('sample');
		if (sample === '') loadSamples();
		else if (sample) loadSamples([{ file: sample, name: sample }]);
		updates.start();
	});
</script>

<svelte:head>
	<title>ticketish</title>
	<meta
		name="description"
		content="Decode UIC 918.3 / 918.9 train ticket barcodes in your browser - including the DB Zugbindung. Nothing leaves your device."
	/>
</svelte:head>

<div class="page">
	<header class="masthead">
		<h1>ticketish</h1>
		<p class="tagline">{tagline}</p>
	</header>

	<section class="intake" aria-label="Scan a ticket">
		<DropZone bind:busy />
		<div class="actions">
			<button onclick={() => (rawOpen = !rawOpen)} aria-expanded={rawOpen}>
				<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
					<rect
						x="2"
						y="5"
						width="20"
						height="14"
						rx="2"
						fill="none"
						stroke="currentcolor"
						stroke-width="2"
					/>
					<rect x="7.5" y="8.5" width="4" height="1.5" fill="currentcolor" />
					<rect x="8.75" y="8.5" width="1.5" height="7" fill="currentcolor" />
					<rect x="7.5" y="14" width="4" height="1.5" fill="currentcolor" />
					<rect x="13.5" y="13.5" width="4" height="1.5" fill="currentcolor" opacity="0.5" />
				</svg>
				Raw input
			</button>
			{#if cameraSupported}
				<button onclick={() => (cameraOpen = true)}>
					<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
						<path
							fill="currentcolor"
							d="M9 3 7.2 5H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-3.2L15 3H9Zm3 5.5A5.5 5.5 0 1 1 6.5 14 5.5 5.5 0 0 1 12 8.5Zm0 2A3.5 3.5 0 1 0 15.5 14 3.5 3.5 0 0 0 12 10.5Z"
						/>
					</svg>
					Scan with camera
				</button>
			{/if}
		</div>
		{#if rawOpen}
			<RawInput onclose={() => (rawOpen = false)} />
		{/if}
	</section>

	{#if updates.ready}
		<!-- Never applied on its own: a scanned ticket is only in memory, and a
		     reload nobody asked for would take it with it. -->
		<p class="update" aria-live="polite">
			A new version of ticketish is available.
			<button onclick={() => updates.apply()}>Reload</button>
		</p>
	{/if}

	{#if store.errors.length}
		<section class="errors" aria-live="polite">
			{#each store.errors as err, i (err + i)}
				<p class="error">
					{err}
					<button onclick={() => store.dismissError(i)} aria-label="Dismiss">✕</button>
				</p>
			{/each}
		</section>
	{/if}

	{#if store.tickets.length}
		<section class="tickets" aria-label="Scanned tickets">
			{#each store.tickets as ticket (ticket.id)}
				<TicketCard {ticket} />
			{/each}
		</section>
	{:else}
		<section class="empty">
			<p>
				No tickets yet. Drop in an image, PDF or Apple Wallet pass, scan with the camera, or
				paste a payload straight in.
			</p>
			<ul class="formats">
				<li>
					<span class="format">UIC 918.3 &amp; 918.9</span>
					🇪🇺 Many European train tickets, Interrail passes, seat reservations, discount cards
				</li>
				<li>
					<span class="format">VDV-KA</span>
					🇩🇪 German public transport: the Deutschlandticket and Verbund tickets
				</li>
				<li>
					<span class="format">RSP6</span>
					🇬🇧 UK National Rail tickets
				</li>
				<li>
					<span class="format">SwissPass / NOVA</span>
					🇨🇭 Swiss mobile tickets
				</li>
				<li>
					<span class="format">BoB</span>
					🇸🇪 Swedish public transport: Skånetrafiken, Västtrafik, SL and the other regional
					authorities
				</li>
				<li>
					<span class="format">SSB &amp; SSB1</span>
					Older barcodes operators like VR (🇫🇮) still issue, plus NS (🇳🇱) and DB (🇩🇪) Keycards
				</li>
				<li>
					<span class="format">ELB</span>
					The Element List Barcode of TAP TSI B.12, on Eurostar and SNCF (🇫🇷) stock
				</li>
				<li>
					<span class="format">IATA BCBP</span>
					✈️ Airline boarding passes
				</li>
				<li>
					<span class="format">Custom formats</span>
					Renfe (🇪🇸), MÁV (🇭🇺), HŽPP (🇭🇷), ČD (🇨🇿), VIA Rail (🇨🇦), SNCF e-billets, TER
					tickets and cards (🇫🇷), TCDD (🇹🇷), Trenitalia (🇮🇹) and UZ (🇺🇦)
				</li>
				<li>
					<span class="format">Partly supported</span>
					NSB (🇳🇴), EAV (🇮🇹) and ZSSK (🇸🇰)
				</li>
				<li>
					<span class="format">Bonus</span>
					🇩🇪 German
					Arbeitsunfähigkeitsbescheinigung (eAU)
				</li>
			</ul>
			<p class="fine">
				Decoding happens entirely in this browser tab. Ticket data is kept in memory only and
				never uploaded anywhere.
			</p>
			<button class="sample" onclick={() => loadSamples()}>Try it with DB sample tickets</button>
		</section>
	{/if}

	<footer>
		<p>
			runs fully offline once installed · inspired by
			<a href="https://zügli.app">zügli</a> ·
			<a href="/credits">credits and licences</a>
		</p>
		<!-- An installed copy can be any age, and the commit and the build time
		     are what turn "it does not do that here" into something answerable.
		     Tapping it asks for a new one: a real control for the people who go
		     looking, set as plain text for everybody else. -->
		<p class="version">
			<a href="https://github.com/s8n/ticketish" target="_blank" rel="noopener">source code</a> ·
			<button type="button" class="build" onclick={() => updates.check(true)} title="Check for updates"
				>{version}</button
			>{#if updates.checking}<span class="build">{' '}· checking</span>{:else if updates.upToDate}<span
					class="build">{' '}· up to date</span
				>{/if}
		</p>
	</footer>
</div>

{#if cameraOpen}
	<CameraScanner onclose={() => (cameraOpen = false)} />
{/if}

<style>
	.page {
		max-width: 880px;
		margin: 0 auto;
		padding: 1.5rem 1rem 3rem;
		display: flex;
		flex-direction: column;
		gap: 1.4rem;
	}
	.masthead h1 {
		font-size: 2.4rem;
		font-weight: 700;
		letter-spacing: 0.02em;
		text-transform: none;
	}
	.masthead h1::first-letter {
		color: var(--signal-red);
	}
	.tagline {
		margin: 0.1rem 0 0;
		color: var(--bg-text-soft);
	}
	.intake {
		display: flex;
		flex-direction: column;
		gap: 0.7rem;
	}
	.actions {
		display: flex;
		flex-wrap: wrap;
		justify-content: center;
		gap: 0.6rem;
	}
	.actions button {
		display: inline-flex;
		align-items: center;
		gap: 0.5rem;
		padding: 0.55rem 1.3rem;
		border: 1px solid var(--hairline);
		border-radius: 999px;
		background: transparent;
		color: var(--bg-text);
		font-weight: 500;
	}
	.actions button:hover {
		border-color: var(--rail-blue);
		color: var(--rail-blue);
	}
	/* News rather than a warning, so it borrows the rail blue instead of the
	   red an error is set in. */
	.update {
		margin: 0;
		display: flex;
		justify-content: space-between;
		gap: 1rem;
		align-items: baseline;
		border: 1px solid color-mix(in srgb, var(--rail-blue) 45%, transparent);
		color: var(--rail-blue);
		border-radius: 6px;
		padding: 0.45rem 0.7rem;
		font-size: 0.88rem;
	}
	.update button {
		background: none;
		border: none;
		color: inherit;
		padding: 0;
		font: inherit;
		text-decoration: underline;
		cursor: pointer;
		white-space: nowrap;
	}
	.errors {
		display: flex;
		flex-direction: column;
		gap: 0.4rem;
	}
	.error {
		margin: 0;
		display: flex;
		justify-content: space-between;
		gap: 1rem;
		align-items: baseline;
		border: 1px solid color-mix(in srgb, var(--signal-red) 50%, transparent);
		color: var(--signal-red);
		border-radius: 6px;
		padding: 0.45rem 0.7rem;
		font-size: 0.88rem;
	}
	.error button {
		background: none;
		border: none;
		color: inherit;
		padding: 0;
	}
	.tickets {
		display: flex;
		flex-direction: column;
		gap: 1.1rem;
	}
	.empty {
		border-top: 1px solid var(--hairline);
		padding-top: 1rem;
	}
	.empty p {
		margin: 0 0 0.6rem;
	}
	.formats {
		list-style: none;
		margin: 0 0 0.9rem;
		padding: 0;
		display: grid;
		gap: 0.3rem 1rem;
		grid-template-columns: max-content 1fr;
	}
	.formats li {
		display: grid;
		grid-column: 1 / -1;
		grid-template-columns: subgrid;
		align-items: baseline;
	}
	.format {
		font-family: var(--font-display);
		text-transform: uppercase;
		letter-spacing: 0.07em;
		font-weight: 600;
		font-size: 0.85rem;
		color: var(--bg-text);
		white-space: nowrap;
	}
	.formats li {
		color: var(--bg-text-soft);
		font-size: 0.92rem;
	}
	@supports not (grid-template-columns: subgrid) {
		.formats li {
			display: block;
		}
		.format::after {
			content: ' · ';
		}
	}
	.fine {
		font-size: 0.85rem;
		color: var(--bg-text-soft);
	}
	.sample {
		background: transparent;
		border: 1px solid var(--hairline);
		border-radius: 999px;
		padding: 0.45rem 1.1rem;
		color: var(--bg-text);
		font-weight: 500;
	}
	.sample:hover {
		border-color: var(--rail-blue);
		color: var(--rail-blue);
	}
	footer {
		margin-top: 1rem;
		border-top: 1px solid var(--hairline);
		padding-top: 0.8rem;
		font-size: 0.8rem;
		color: var(--bg-text-soft);
	}
	footer p {
		margin: 0;
	}
	.version {
		margin-top: 0.35rem;
	}
	/* Only the build string is set as machine text; the link beside it is part
	   of the footer's prose. */
	.build {
		font-family: var(--font-mono);
		font-size: 0.72rem;
		opacity: 0.7;
	}
	/* A button so that a keyboard and a screen reader can reach it, wearing
	   the surrounding text's clothes so that nothing announces itself. */
	.version button {
		color: inherit;
		background: none;
		border: none;
		padding: 0;
		cursor: pointer;
	}
	footer a {
		color: inherit;
	}
</style>
