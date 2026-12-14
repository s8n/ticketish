// SPDX-FileCopyrightText: 2026 ave
// SPDX-License-Identifier: MIT OR EUPL-1.2

/**
 * The VDV view shows what the parser reads. Rendered server side from an
 * invented ticket, so the lookup tables have not loaded and organisations
 * show as numbers.
 */
import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import VdvView from '../src/lib/components/VdvView.svelte';
import { parseVdv } from '../src/lib/tickets/vdv/vdv.ts';
import { tlv, concat } from './helpers/build.ts';
import { buildVdv, vdvHeader, vdvDateTime } from './helpers/vdv.ts';

const header = vdvHeader({
	ticketId: 4242,
	ticketOrgId: 77,
	productNumber: 9999,
	productOrgId: 6292,
	validFrom: vdvDateTime(2024, 5, 1, 0, 0),
	validUntil: vdvDateTime(2024, 6, 1, 3, 0)
});

const basic = new Uint8Array(17);
basic.set([25, 1, 1, 2, 0, 0, 3, 2, 0x00, 0x04, 0xd2, 0x04, 0xe2, 4, 0, 0, 5]);

/** Common transaction data with a terminal and a location type. */
function common(locationType: number): Uint8Array {
	const d = new Uint8Array(17);
	d.set([0x00, 0x4d, 17, 0x00, 0x03, 0x00, 0x4d], 0);
	d[11] = locationType;
	d.set([0x00, 0x00, 0x08, 0x00, 0x4d], 12);
	return d;
}

function view(locationType: number): string {
	const built = buildVdv({
		header,
		productData: concat(
			tlv(0xda, basic),
			tlv(0xdc, new Uint8Array([0x25, 0x00, 0x00, 0xe0])),
			tlv(0xd7, new Uint8Array([...'T0A1B2C3'].map((c) => c.charCodeAt(0))))
		),
		commonTransaction: common(locationType),
		issueData: new Uint8Array([0, 0, 0, 5, 1, 0, 0, 0, 6, 0, 0, 7])
	});
	const barcode = parseVdv(built.barcode, built.caKeys);
	expect(barcode.error).toBeUndefined();
	return render(VdvView, { props: { barcode } }).body;
}

describe('VdvView', () => {
	const body = view(11);

	it('names the codes in the basic data and gives the price units', () => {
		expect(body).toContain('Mastercard');
		expect(body).toContain('Erwachsener');
		expect(body).toContain('S-Bahn');
		expect(body).toContain('2. Klasse');
		expect(body).toMatch(/12,34\sEUR/);
		expect(body).toContain('12,5 %');
		expect(body).toMatch(/Travellers<\/dt>[\s\S]*?2 ×\s*Erwachsener/);
		expect(body).not.toContain('paymentType');
	});

	it('shows the terminal, the SAM sequence numbers and the payload', () => {
		expect(body).toContain('eOnline Ticketserver');
		expect(body).toContain('no. 3');
		expect(body).toMatch(/<code>5<\/code> · <code>6<\/code>/);
		expect(body).toContain('Recovered ticket');
	});

	it('shows the spatial validity and the identification medium', () => {
		expect(body).toContain('Zones');
		expect(body).toContain('M-2');
		expect(body).toContain('Telefonnummer');
		expect(body).toContain('0A1B2C3');
	});

	it('shows the sale location with its type, and leaves it out when none is given', () => {
		expect(body).toContain('Sale location');
		expect(body).toContain('Verkaufsstelle');
		expect(view(255)).not.toContain('Sale location');
	});
});
