// SPDX-FileCopyrightText: 2026 ave
// SPDX-License-Identifier: MIT OR EUPL-1.2

/**
 * The VDV-KA Flächenelement, from invented bytes: a type, an organisation
 * and a body for each variant shape.
 */
import { describe, expect, it } from 'vitest';
import { parseSpatialValidity, spatialRows } from '../src/lib/tickets/vdv/spatial.ts';
import { parseVdv } from '../src/lib/tickets/vdv/vdv.ts';
import { tlv, concat } from './helpers/build.ts';
import { buildVdv, vdvHeader, vdvDateTime } from './helpers/vdv.ts';

const bytes = (...b: number[]) => new Uint8Array(b);
const rows = (data: Uint8Array, productOrgId?: number) =>
	Object.fromEntries(spatialRows(parseSpatialValidity(data)!, productOrgId).map((r) => [r.label, r.value]));

describe('VDV spatial validity', () => {
	it('reads a tariff point list of three byte IDs', () => {
		const s = parseSpatialValidity(bytes(0x0d, 0x00, 0x64, 0x00, 0x00, 0x05, 0x01, 0x00, 0x00));
		expect(s).toMatchObject({ typeCode: 0x0d, variant: 'D', orgId: 100, points: [5, 0x010000] });
	});

	it('reads two byte IDs big-endian', () => {
		const s = parseSpatialValidity(bytes(0x10, 0x00, 0x64, 0x00, 0x03, 0x01, 0x00));
		expect(s?.points).toEqual([3, 0x0100]);
	});

	it('reads from, to and via in their written order', () => {
		// variant C: VonTP, NachTP, then the via points
		const s = parseSpatialValidity(bytes(0x0c, 0x00, 0x00, 0x00, 0x01, 0x00, 0x02, 0x00, 0x03, 0x00, 0x04));
		expect(s).toMatchObject({ variant: 'C', orgId: 0, from: 1, to: 2, via: [3, 4] });
		expect(rows(bytes(0x0c, 0x00, 0x00, 0x00, 0x01, 0x00, 0x02, 0x00, 0x03))).toMatchObject({
			From: '1',
			To: '2',
			Via: '3'
		});
	});

	it('reads a start stop and its destinations', () => {
		const s = parseSpatialValidity(bytes(0x21, 0x00, 0x64, 0x00, 0x00, 0x07, 0x00, 0x00, 0x08, 0x00, 0x00, 0x09));
		expect(s).toMatchObject({ variant: 'I', startStop: 7, destinations: [8, 9] });
	});

	it('reads a bit list most significant bit first', () => {
		// variant K: a start stop, then one bit per zone
		const s = parseSpatialValidity(bytes(0x29, 0x00, 0x64, 0x00, 0x00, 0x00, 0xb0, 0x01));
		expect(s).toMatchObject({ variant: 'K', startStop: 0, bits: [0, 2, 3, 15], bitsHex: 'b001' });
		expect(rows(bytes(0x29, 0x00, 0x64, 0x00, 0x00, 0x00, 0xb0, 0x01))['Bit list']).toBe('0, 2, 3, 15 (b001)');
	});

	it("names MVG's zones with zone M first", () => {
		const r = rows(bytes(0x29, 0x18, 0x94, 0x00, 0x00, 0x00, 0xf0));
		expect(r.Zones).toBe('M-3 (f0)');
		expect(r['Start stop']).toBe('–');
	});

	it("uses the product's organisation when the element gives none", () => {
		// org 0 in the element, MVG as the product's organisation
		expect(rows(bytes(0x25, 0x00, 0x00, 0xc0), 6292).Zones).toBe('M, 1 (c0)');
	});

	it('names the Länder on a Länder-Ticket', () => {
		const r = rows(bytes(0x10, 0x13, 0x88, 0x00, 0x03, 0x00, 0x10));
		expect(r['Valid in (Land)']).toBe('Bayern (3), Schleswig-Holstein (16)');
		expect(rows(bytes(0x10, 0x13, 0x88, 0x00, 0x01))['Valid in (Land)']).toBe('Deutschland (1)');
	});

	it('says a City-Ticket area is a DB station number', () => {
		const r = rows(bytes(0x0d, 0x18, 0x76, 0x7a, 0x12, 0x01));
		expect(r['Valid in (DB station number (IBNR))']).toBe(String(0x7a1201));
	});

	it('keeps variants L and M and unknown types raw', () => {
		expect(parseSpatialValidity(bytes(0x31, 0x00, 0x64, 0x01, 0x02, 0x03))).toEqual({
			typeCode: 0x31,
			variant: 'L',
			orgId: 100,
			rawHex: '010203'
		});
		expect(parseSpatialValidity(bytes(0x02, 0x00, 0x64, 0x01, 0x02, 0x03))).toMatchObject({
			variant: null,
			rawHex: '010203'
		});
	});

	it('keeps a body that does not divide into IDs raw', () => {
		const s = parseSpatialValidity(bytes(0x0d, 0x00, 0x64, 0x00, 0x00, 0x05, 0x01));
		expect(s).toMatchObject({ variant: 'D', rawHex: '00000501' });
		expect(s?.points).toBeUndefined();
	});

	it('is read off the 0xDC and 0xD9 elements of a ticket', () => {
		const header = vdvHeader({
			ticketId: 1,
			ticketOrgId: 77,
			productNumber: 1,
			productOrgId: 6292,
			validFrom: vdvDateTime(2024, 5, 1, 0, 0),
			validUntil: vdvDateTime(2024, 5, 2, 0, 0)
		});
		const built = buildVdv({
			header,
			productData: concat(tlv(0xdc, bytes(0x25, 0x00, 0x00, 0x80)), tlv(0xd9, bytes(0x0f, 0x00, 0x64, 0x00, 0x09)))
		});
		const elements = parseVdv(built.barcode, built.caKeys).tickets[0].productData;
		expect(elements.find((e) => e.tag === 0xdc)?.spatial).toMatchObject({ variant: 'J', bits: [0] });
		expect(elements.find((e) => e.tag === 0xd9)).toMatchObject({
			name: 'Alternative spatial validity',
			spatial: { variant: 'D', points: [9] }
		});
	});
});
