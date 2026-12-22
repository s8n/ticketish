<script lang="ts">
	// SPDX-FileCopyrightText: 2026 ave
	// SPDX-License-Identifier: MIT OR EUPL-1.2

	import type { SncfCard } from '../tickets/sncf/card.ts';
	import { digitClassLabel, fmtDateOrNull } from '../tickets/format.ts';
	import SimpleTicketView, { type Row } from './SimpleTicketView.svelte';
	import UnidentifiedFields from './UnidentifiedFields.svelte';

	let { card }: { card: SncfCard } = $props();

	const rows = $derived<Row[]>([
		['Card number', card.cardNumber],
		['Bought or valid from', fmtDateOrNull(card.startDate)],
		['Valid until', fmtDateOrNull(card.validUntil)],
		['Class', digitClassLabel(card.travelClass)],
		['Holder', [card.forename, card.surname].filter(Boolean).join(' ')],
		['Date of birth', fmtDateOrNull(card.dateOfBirth)],
		['Tariff', card.tariffCode],
		['PNR', card.pnr],
		['Document number', card.documentNumber],
		['Barcode version', card.barcodeVersion.trim() || null],
		['Specimen', card.specimen ? 'Yes, not a valid card' : null]
	]);
</script>

<SimpleTicketView
	title={card.productName ?? 'SNCF card'}
	{rows}
	note={card.validUntil ? null : 'The barcode does not say when the card expires.'}
/>
<UnidentifiedFields fields={card.unidentified} />
