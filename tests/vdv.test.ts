// SPDX-FileCopyrightText: 2026 ave
// SPDX-License-Identifier: MIT OR EUPL-1.2

/**
 * VDV-KA. The ticket is recovered out of an ISO 9796-2 signature, and the
 * issuer key out of a CV certificate signed by a CA, so the test builds that
 * whole chain with throwaway keys. No real ticket is involved.
 */
import { describe, expect, it } from 'vitest';
import {
	parseVdv,
	isVdv,
	vdvIdentificationTypeName,
	vdvLocationTypeName,
	vdvPassengerTypeName,
	vdvPaymentTypeName,
	vdvServiceClassName,
	vdvTerminalTypeName,
	vdvTransportCategoryName
} from '../src/lib/tickets/vdv/vdv.ts';
import { tlv, concat } from './helpers/build.ts';
import { buildVdv, vdvHeader, vdvDateTime, wrapMotics } from './helpers/vdv.ts';

const HEADER = vdvHeader({
	ticketId: 12345678,
	ticketOrgId: 77,
	productNumber: 9999,
	productOrgId: 6292,
	validFrom: vdvDateTime(2024, 5, 1, 0, 0),
	validUntil: vdvDateTime(2024, 6, 1, 3, 0)
});

/** Basic data element: payment type, price and VAT. */
const BASIC_DATA = (() => {
	const d = new Uint8Array(17);
	d[0] = 6; // EC-Karte / Lastschrift
	d[7] = 2; // second class
	d[8] = 0x00;
	d[9] = 0x13;
	d[10] = 0x22; // price base 0x001322 cents, which is 48.98
	d[12] = 7; // VAT rate
	return d;
})();

describe('VDV tickets', () => {
	const built = buildVdv({ header: HEADER, productData: tlv(0xda, BASIC_DATA) });

	it('recognises the envelope', () => {
		expect(isVdv(built.barcode)).toBe(true);
	});

	it('walks the certificate chain and reads the ticket', () => {
		const result = parseVdv(built.barcode, built.caKeys);
		expect(result.error).toBeUndefined();
		expect(result.recovered).toBe(true);
		expect(result.container).toBe('plain');
		expect(result.caReference).toBe(built.caReference);
		expect(result.certificateHolder).toBe(built.holderName);

		expect(result.tickets).toHaveLength(1);
		const t = result.tickets[0];
		expect(t.ticketId).toBe(12345678);
		expect(t.ticketOrgId).toBe(77);
		expect(t.productNumber).toBe(9999);
		expect(t.productOrgId).toBe(6292);
		expect(t.validityStart).toBe('2024-05-01T00:00:00');
		expect(t.validityEnd).toBe('2024-06-01T03:00:00');
		expect(t.version).toBe('1.10.7');
	});

	it('reads the SAM sequence numbers and the product transaction data', () => {
		const issueData = new Uint8Array([0, 0, 1, 0, 2, 0, 0, 1, 1, 0, 0, 9]);
		const withIssue = buildVdv({
			header: HEADER,
			productData: tlv(0xda, BASIC_DATA),
			issueData,
			productTransaction: new Uint8Array([0xab, 0xcd])
		});
		const t = parseVdv(withIssue.barcode, withIssue.caKeys).tickets[0];
		expect(t.samSequenceNumber1).toBe(256);
		expect(t.samVersion).toBe(2);
		expect(t.samSequenceNumber2).toBe(257);
		expect(t.samId).toBe(9);
		expect(t.productTransactionHex).toBe('abcd');
	});

	it('decodes the basic data element', () => {
		const result = parseVdv(built.barcode, built.caKeys);
		const element = result.tickets[0].productData.find((e) => e.tag === 0xda);
		expect(element?.basic).toMatchObject({
			paymentType: 6,
			serviceClass: 2,
			price: 0x1322,
			vatRate: 7
		});
		expect(vdvPaymentTypeName(6)).toBe('EC-Karte / Lastschrift');
		expect(vdvServiceClassName(2)).toBe('2. Klasse');
		expect(vdvServiceClassName(3)).toBeUndefined();
	});

	it('reads the travellers who come along', () => {
		const data = BASIC_DATA.slice();
		data.set([1, 3, 2, 1], 2); // three of type 1, one of type 2
		const built = buildVdv({ header: HEADER, productData: tlv(0xda, data) });
		const basic = parseVdv(built.barcode, built.caKeys).tickets[0].productData[0].basic;
		expect(basic?.coTravellers).toEqual([
			{ passengerType: 1, count: 3 },
			{ passengerType: 2, count: 1 }
		]);

		const own = buildVdv({ header: HEADER, productData: tlv(0xda, BASIC_DATA) });
		expect(parseVdv(own.barcode, own.caKeys).tickets[0].productData[0].basic?.coTravellers).toEqual([]);
	});

	it('names passenger types, transport categories, terminals and locations', () => {
		expect(vdvPassengerTypeName(1)).toBe('Erwachsener');
		expect(vdvPassengerTypeName(9)).toBe('Personal');
		expect(vdvPassengerTypeName(0)).toBeUndefined();
		expect(vdvTransportCategoryName(3)).toBe('S-Bahn');
		// a cell the reproduced table runs together with its neighbour
		expect(vdvTransportCategoryName(10)).toBeUndefined();
		expect(vdvTerminalTypeName(17)).toBe('eOnline Ticketserver');
		expect(vdvLocationTypeName(255)).toBe('keine Angabe');
		expect(vdvLocationTypeName(212)).toBe('HAFAS-ID');
	});

	it('names payment types by the VDV-KA code table', () => {
		const payment = (code: number) => {
			const data = BASIC_DATA.slice();
			data[0] = code;
			const built = buildVdv({ header: HEADER, productData: tlv(0xda, data) });
			return vdvPaymentTypeName(parseVdv(built.barcode, built.caKeys).tickets[0].productData[0].basic!.paymentType);
		};
		expect(payment(3)).toBe('Kreditkarte');
		expect(payment(5)).toBe('POB/PEB');
		expect(payment(26)).toBe('Visa');
		expect(payment(111)).toBe('PayPal');
		// unassigned in the table, so shown as the code
		expect(payment(2)).toBeUndefined();
	});

	it('reads the same ticket inside a MOTICS container', () => {
		const wrapped = wrapMotics(built.barcode);
		expect(isVdv(wrapped)).toBe(true);
		const result = parseVdv(wrapped, built.caKeys);
		expect(result.error).toBeUndefined();
		expect(result.container).toBe('motics');
		expect(result.containerIdentifier).toBe('G&D');
		expect(result.tickets[0].ticketId).toBe(12345678);
	});

	it('splits the identification medium into its type and number', () => {
		const medium = (bytes: number[]) => {
			const element = tlv(0xd7, new Uint8Array(bytes));
			const built = buildVdv({ header: HEADER, productData: concat(tlv(0xda, BASIC_DATA), element) });
			return parseVdv(built.barcode, built.caKeys).tickets[0].productData.find((e) => e.tag === 0xd7);
		};
		const text = (s: string) => [...s].map((c) => c.charCodeAt(0));

		// a phone-bound ticket whose number is a token, not a phone number
		const token = medium(text('T0123456789ABCDEF'));
		expect(token?.medium).toEqual({ type: 'T', number: '0123456789ABCDEF' });
		expect(vdvIdentificationTypeName('T')).toBe('Telefonnummer');

		// Ö as the single ISO 8859-15 byte, and as its UTF-8 bytes
		expect(medium([0xd6, ...text('42')])?.medium).toEqual({ type: 'Ö', number: '42' });
		expect(medium([0xc3, 0x96, ...text('42')])?.medium).toEqual({ type: 'Ö', number: '42' });
		expect(vdvIdentificationTypeName('Ö')).toBe('ÖPNV-Kundenkarte');
	});

	it('reads the identification medium the same inside a MOTICS container', () => {
		const element = tlv(0xd7, new Uint8Array([...'P1234'].map((c) => c.charCodeAt(0))));
		const built = buildVdv({ header: HEADER, productData: concat(tlv(0xda, BASIC_DATA), element) });
		const wrapped = parseVdv(wrapMotics(built.barcode), built.caKeys);
		expect(wrapped.tickets[0].productData.find((e) => e.tag === 0xd7)?.medium).toEqual({
			type: 'P',
			number: '1234'
		});
	});

	it('leaves a non-textual identification medium as hex', () => {
		const binary = tlv(0xd7, new Uint8Array([0x00, 0xff, 0x10, 0x80, 0x01]));
		const built = buildVdv({ header: HEADER, productData: concat(tlv(0xda, BASIC_DATA), binary) });
		const element = parseVdv(wrapMotics(built.barcode), built.caKeys).tickets[0].productData.find(
			(e) => e.tag === 0xd7
		);
		expect(element?.medium).toBeUndefined();
		expect(element?.hex).toBe('00ff108001');
	});

	it('reads the line and line trip elements', () => {
		const line = tlv(0xdd, new Uint8Array([0x18, 0x94, 0x00, 0x2a, 0x00, 0x64, 0x01, 0x02, 0x03]));
		const trip = tlv(0xd8, new Uint8Array([0x00, 0x2a, 0x00, 0x64, 0x00, 0x01, 0x00]));
		const withLine = buildVdv({ header: HEADER, productData: concat(tlv(0xda, BASIC_DATA), line, trip) });
		const elements = parseVdv(withLine.barcode, withLine.caKeys).tickets[0].productData;

		const dd = elements.find((e) => e.tag === 0xdd);
		expect(dd?.name).toBe('Line');
		expect(dd?.line).toEqual({ pvOrgId: 6292, dlOrgId: 42, lineNumber: 100, destinationStop: 0x010203 });

		const d8 = elements.find((e) => e.tag === 0xd8);
		expect(d8?.name).toBe('Line trip');
		expect(d8?.lineTrip).toEqual({ dlOrgId: 42, lineNumber: 100, tripNumber: 256 });
	});

	it('leaves a line element of another length raw', () => {
		const line = tlv(0xdd, new Uint8Array([0x01, 0x02, 0x03]));
		const built = buildVdv({ header: HEADER, productData: concat(tlv(0xda, BASIC_DATA), line) });
		const dd = parseVdv(built.barcode, built.caKeys).tickets[0].productData.find((e) => e.tag === 0xdd);
		expect(dd?.line).toBeUndefined();
		expect(dd?.hex).toBe('010203');
	});

	it('shows the info text as text', () => {
		const info = tlv(0xc7, new Uint8Array([...'Gültig'].map((c) => c.charCodeAt(0))));
		const built = buildVdv({ header: HEADER, productData: concat(tlv(0xda, BASIC_DATA), info) });
		const c7 = parseVdv(built.barcode, built.caKeys).tickets[0].productData.find((e) => e.tag === 0xc7);
		expect(c7?.name).toBe('Info text');
		expect(c7?.text).toBe('Gültig');
	});

	it("reads RMV's fixed product data record", () => {
		const d = new Uint8Array(0x44);
		d.set([0x7f, 0x00, 0x01], 1); // start tariff point; 0x7f also makes it no valid TLV
		d.set([0x00, 0x00, 0x02], 7); // end tariff point
		d[23] = 3; // price level
		d.set([0x00, 0x04, 0xb0], 24); // 12.00 EUR
		d.set([0x02, 0xbc], 27); // 7 % in hundredths
		d.set([...'Erika#Muster'].map((c) => c.charCodeAt(0)), 34);
		d[59] = 2;
		d.set([0x19, 0x90, 0x01, 0x02], 60);
		const rmvHeader = vdvHeader({
			ticketId: 1,
			ticketOrgId: 36,
			productNumber: 1,
			productOrgId: 36,
			validFrom: vdvDateTime(2024, 5, 1, 0, 0),
			validUntil: vdvDateTime(2024, 5, 2, 0, 0)
		});
		const built = buildVdv({ header: rmvHeader, productData: d });
		const [element] = parseVdv(built.barcode, built.caKeys).tickets[0].productData;
		expect(element.name).toBe('RMV product data');
		expect(element.rmvProduct).toEqual({
			startTariffPoint: 0x7f0001,
			endTariffPoint: 2,
			priceLevel: 3,
			price: 1200,
			vatRate: 7,
			passenger: {
				gender: 'female',
				dateOfBirth: '1990-01-02',
				forename: 'Erika',
				surname: 'Muster',
				abbreviated: false
			}
		});
	});

	it("reads RMV's PV container, and only on an RMV product", () => {
		const container = tlv(0xde, new Uint8Array([0x00, 0x2a, ...[...'ABC    '].map((c) => c.charCodeAt(0)), 0x01, 0x02]));
		const header = (productOrgId: number) =>
			vdvHeader({
				ticketId: 1,
				ticketOrgId: productOrgId,
				productNumber: 1,
				productOrgId,
				validFrom: vdvDateTime(2024, 5, 1, 0, 0),
				validUntil: vdvDateTime(2024, 5, 2, 0, 0)
			});
		const de = (productOrgId: number) => {
			const built = buildVdv({ header: header(productOrgId), productData: concat(tlv(0xda, BASIC_DATA), container) });
			return parseVdv(built.barcode, built.caKeys).tickets[0].productData.find((e) => e.tag === 0xde);
		};
		expect(de(36)?.rmvPrivate).toEqual({ orgId: 42, operator: 'ABC', restHex: '0102' });
		expect(de(6292)?.rmvPrivate).toBeUndefined();
		expect(de(6292)?.name).toBe('Product owner data');
	});

	it('reports an unknown CA instead of throwing', () => {
		const result = parseVdv(built.barcode, {});
		expect(result.recovered).toBe(false);
		expect(result.error).toMatch(/no published CA key/);
	});

	it('reports a certificate it cannot recover', () => {
		const other = buildVdv({ header: HEADER, productData: tlv(0xda, BASIC_DATA) });
		// right CA reference, wrong key material
		const result = parseVdv(built.barcode, other.caKeys);
		expect(result.recovered).toBe(false);
		expect(result.error).toMatch(/recovery failed/);
	});

	it('handles multiple authorisations in one envelope', () => {
		// two tickets share the envelope; the parser must read both
		const single = buildVdv({ header: HEADER, productData: tlv(0xda, BASIC_DATA) });
		const items = [...splitTlv(single.barcode)];
		const signature = items.find((i) => i.tag === 0x9e)!;
		const remainder = items.find((i) => i.tag === 0x9a)!;
		const certificate = items.find((i) => i.tag === 0x7f21)!;
		const caReference = items.find((i) => i.tag === 0x42)!;

		const multi = concat(
			tlv(
				0xef,
				concat(
					tlv(0x90, new Uint8Array([2])),
					tlv(0x9e, signature.value),
					tlv(0x9a, remainder.value),
					tlv(0x9e, signature.value),
					tlv(0x9a, remainder.value)
				)
			),
			tlv(0x7f21, certificate.value),
			tlv(0x42, caReference.value)
		);

		const result = parseVdv(multi, single.caKeys);
		expect(result.error).toBeUndefined();
		expect(result.tickets).toHaveLength(2);
		expect(result.tickets[0].ticketId).toBe(result.tickets[1].ticketId);
	});

	it('keeps the authorisations it read when a later one is unreadable', () => {
		const single = buildVdv({ header: HEADER, productData: tlv(0xda, BASIC_DATA) });
		const items = [...splitTlv(single.barcode)];
		const value = (tag: number) => items.find((i) => i.tag === tag)!.value;
		const damaged = new Uint8Array(value(0x9e));
		damaged[10] ^= 0xff;

		const multi = concat(
			tlv(
				0xef,
				concat(
					tlv(0x90, new Uint8Array([2])),
					tlv(0x9e, value(0x9e)),
					tlv(0x9a, value(0x9a)),
					tlv(0x9e, damaged),
					tlv(0x9a, value(0x9a))
				)
			),
			tlv(0x7f21, value(0x7f21)),
			tlv(0x42, value(0x42))
		);

		const result = parseVdv(multi, single.caKeys);
		expect(result.tickets).toHaveLength(1);
		expect(result.recovered).toBe(true);
		expect(result.error).toMatch(/recovery failed/);
	});
});

/** Minimal TLV split, only used to take an envelope apart again. */
function* splitTlv(data: Uint8Array) {
	let i = 0;
	while (i < data.length) {
		let tag = data[i++];
		if ((tag & 0x1f) === 0x1f) tag = (tag << 8) | data[i++];
		let length = data[i++];
		if (length & 0x80) {
			const n = length & 0x7f;
			length = 0;
			for (let k = 0; k < n; k++) length = (length << 8) | data[i++];
		}
		yield { tag, value: data.subarray(i, i + length) };
		i += length;
	}
}

describe('BER-TLV framing', () => {
	it('refuses a first TLV cut off inside its tag or length', async () => {
		const { parseFirstTlv } = await import('../src/lib/tickets/vdv/tlv.ts');
		expect(() => parseFirstTlv(new Uint8Array([]))).toThrow(/truncated TLV tag/);
		expect(() => parseFirstTlv(new Uint8Array([0x5f]))).toThrow(/truncated TLV tag/);
		expect(() => parseFirstTlv(new Uint8Array([0x5f, 0x37]))).toThrow(/truncated TLV length/);
		// a long form length whose bytes are not there
		expect(() => parseFirstTlv(new Uint8Array([0x9e, 0x82, 0x01]))).toThrow(/unsupported TLV length/);
		expect(parseFirstTlv(new Uint8Array([0x9e, 0x01, 0xaa, 0xff])).end).toBe(3);
	});
});
