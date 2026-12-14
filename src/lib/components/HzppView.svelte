<script lang="ts">
	// SPDX-FileCopyrightText: 2026 ave
	// SPDX-License-Identifier: MIT OR EUPL-1.2

	import type { HzppSegment, HzppTicket } from '../tickets/hzpp/hzpp.ts';
	import { fmtPrice, fmtZoned } from '../tickets/format.ts';
	import SimpleTicketView, { type Row } from './SimpleTicketView.svelte';
	import RouteLine from './RouteLine.svelte';
	import { loadUicStations, uicStationLabel } from '../tickets/stations.ts';
	import { table } from './table.svelte.ts';
	import { hzppRouteStations, loadHzppRoutes } from '../tickets/hzpp/routes.ts';

	let { ticket }: { ticket: HzppTicket } = $props();

	// The station ids are UIC codes, so the bundled table names the larger ones.
	const stations = table(loadUicStations, () => !ticket.encrypted);

	const station = (id: number) => uicStationLabel(stations.value, id);

	// The stations a route runs via, only fetched for a ticket that has one.
	const routes = table(
		loadHzppRoutes,
		() => !ticket.encrypted && ticket.segments.some((s) => s.routeNumber)
	);

	/** The stations a route runs via, with its number beside them. */
	function via(seg: HzppSegment): string | null {
		if (!seg.routeNumber) return null;
		const stops = hzppRouteStations(routes.value, seg.routeNumber);
		if (!stops?.length) return `route ${seg.routeNumber}`;
		return `${stops.map((id) => station(id) ?? String(id)).join(' · ')} (route ${seg.routeNumber})`;
	}

	const outward = $derived(ticket.encrypted ? null : (ticket.segments[0] ?? null));
	const inward = $derived(ticket.encrypted ? null : (ticket.segments[1] ?? null));

	/** Local time, since an HŽPP ticket is read where the train runs. */
	const fmtLocal = (iso: string | null) => fmtZoned(iso, 'Europe/Zagreb');

	function trains(seg: HzppSegment): string | null {
		if (!seg.trains.length) return null;
		return seg.trains
			.map((t) =>
				[
					`train ${t.trainNumber}`,
					t.seat ? `seat ${t.seat}` : null,
					t.reservationReference ? `ref ${t.reservationReference}` : null
				]
					.filter(Boolean)
					.join(' · ')
			)
			.join('; ');
	}

	const passengers = $derived(
		ticket.encrypted
			? null
			: ticket.passengers.map((p) => `${p.count}× ${p.passengerTypeName}`).join(', ') || null
	);

	const returnLeg = $derived(
		inward
			? [
					`${station(inward.originStation) ?? '–'} - ${station(inward.destinationStation) ?? '–'}`,
					inward.routeNumber ? `via ${via(inward)}` : null,
					trains(inward),
					inward.travelClassName
				]
					.filter(Boolean)
					.join(' · ')
			: null
	);

	const rows = $derived<Row[]>(
		ticket.encrypted
			? []
			: [
					['Valid from', fmtLocal(ticket.validFrom)],
					['Valid until', fmtLocal(ticket.validUntil)],
					['Class', outward?.travelClassName],
					['Train type', outward?.trainTypeName],
					['Trains', outward ? trains(outward) : null],
					['Passengers', passengers],
					['Ticket number', ticket.ticketNumber],
					['Price', fmtPrice(ticket.price, ticket.currency, 2)],
					['Via', outward ? via(outward) : null],
					['Return', returnLeg],
					['Extended validity', ticket.extendedValidity ? 'yes' : null],
					['Bought on board', ticket.issuedOnBoard ? 'yes' : null]
				]
	);
</script>

{#if ticket.encrypted}
	<div class="sealed">
		<header><span class="product">HŽPP ticket</span></header>
		<p class="note">
			This one is encrypted: {ticket.cipherLength} bytes of AES-CBC ciphertext with the initialisation
			vector in the last 16. HŽPP does not publish the key and nothing here can decrypt it, so the
			ticket can be identified but not read.
		</p>
	</div>
{:else}
	<SimpleTicketView
		title={ticket.ticketTypeName}
		from={outward ? station(outward.originStation) : null}
		to={outward ? station(outward.destinationStation) : null}
		{rows}
	/>
	{#if inward}
		<div class="block">
			<h4 class="block-title">Return</h4>
			<RouteLine
				from={station(inward.originStation)}
				to={station(inward.destinationStation)}
				size="sm"
			/>
		</div>
	{/if}
{/if}

<style>
	.sealed {
		display: flex;
		flex-direction: column;
		gap: 0.6rem;
	}
	.note {
		margin: 0;
		font-size: 0.82rem;
		color: var(--ink-soft);
	}
</style>
