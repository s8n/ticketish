// SPDX-FileCopyrightText: 2026 ave
// SPDX-License-Identifier: MIT OR EUPL-1.2

/**
 * The older České dráhy barcode, magic `#CD01`.
 *
 * Payloads are assembled by the `build` helper below from invented values.
 * The offsets it writes were established from real tickets; no value from
 * one appears here.
 */
import { describe, expect, it } from 'vitest';
import { parsePayload } from '../src/lib/tickets/parse.ts';
import { isCdLegacy, parseCdLegacy } from '../src/lib/tickets/cd/legacy.ts';

/** Days between the OLE epoch (1899-12-30) and the Unix one. */
const OLE_EPOCH_DAYS = 25569;

/** A local wall clock as the OLE automation date the record stores. */
const ole = (iso: string) => Date.parse(`${iso}Z`) / 86400000 + OLE_EPOCH_DAYS;

function build({
	issued = '2014-07-01T04:59',
	validFrom = '2014-07-01T00:00',
	validUntil = '2014-07-02T00:00',
	magic = '#CD01',
	length = 63,
	saleCounter = 101,
	ticketNumber = 1234,
	issuingStation = 5400010,
	pointOfSale = 4321,
	fromStation = 5400020,
	toStation = 5400030
} = {}): Uint8Array {
	const out = new Uint8Array(length);
	for (let i = 0; i < magic.length; i++) out[i] = magic.charCodeAt(i);
	const v = new DataView(out.buffer);
	// filler, so the record is not all zeroes around the fields that matter
	for (let i = 5; i < 17; i++) out[i] = (i * 7) & 0xff;
	if (issued) v.setFloat64(17, ole(issued), true);
	if (validFrom) v.setFloat64(34, ole(validFrom), true);
	if (validUntil) v.setFloat64(42, ole(validUntil), true);
	if (length < 63) return out;
	v.setUint32(9, saleCounter, true);
	v.setUint32(13, ticketNumber, true);
	v.setUint32(25, issuingStation, true);
	v.setUint16(30, pointOfSale, true);
	v.setUint32(50, fromStation, true);
	v.setUint32(54, toStation, true);
	return out;
}

describe('#CD01 tickets', () => {
	it('reads the three timestamps, as local time with no zone applied', () => {
		const c = parsePayload(build());
		expect(c.kind).toBe('cd-legacy');
		if (c.kind !== 'cd-legacy') return;

		// the face prints the issuing stamp to the minute
		expect(c.ticket.issued).toBe('2014-07-01T04:59');
		expect(c.ticket.validFrom).toBe('2014-07-01T00:00');
		expect(c.ticket.validUntil).toBe('2014-07-02T00:00');
	});

	it('handles a validity that ends at six the next morning', () => {
		// which is how the shorter ČD fares are written
		const t = parseCdLegacy(build({ validUntil: '2013-02-04T06:00' }));
		expect(t.validUntil).toBe('2013-02-04T06:00');
	});

	it('reads the stations, ticket number and point of sale, little-endian', () => {
		const t = parseCdLegacy(build());
		expect(t.fromStation).toBe(5400020);
		expect(t.toStation).toBe(5400030);
		expect(t.issuingStation).toBe(5400010);
		expect(t.pointOfSale).toBe(4321);
		expect(t.saleCounter).toBe(101);
		// printed as seven digits, split four and three
		expect(t.ticketNumber).toBe('*0001-234');
		expect(parseCdLegacy(build({ ticketNumber: 7654321 })).ticketNumber).toBe('*7654-321');
	});

	it('lists every byte no field reads, exactly once', () => {
		const t = parseCdLegacy(build());
		// magic, counter, ticket number, issued, issuing station, point of
		// sale, validity and the two stations
		const read: [number, number][] = [
			[0, 5], [9, 13], [13, 17], [17, 25], [25, 29], [30, 32], [34, 42], [42, 50],
			[50, 54], [54, 58]
		];
		const seen = new Array(63).fill(0);
		for (const [s, e] of [...read, ...t.unidentified.map((f) => [f.start, f.end] as const)])
			for (let i = s; i < e; i++) seen[i]++;
		expect(seen.every((n) => n === 1)).toBe(true);
		expect(t.unidentified.find((f) => f.start === 5)!.raw).toBe('23 2a 31 38');
	});

	it('rejects anything that is not this record', () => {
		expect(isCdLegacy(build())).toBe(true);

		// the magic is the whole of the identification, plus a real date
		expect(isCdLegacy(build({ magic: '#CD02' }))).toBe(false);
		expect(isCdLegacy(build({ magic: '#UT01' }))).toBe(false);
		// a fixed 63 bytes
		expect(isCdLegacy(build({ length: 62 }))).toBe(false);
		expect(isCdLegacy(build({ length: 64 }))).toBe(false);
		// the issuing stamp has to be a plausible date
		expect(isCdLegacy(build({ issued: '' }))).toBe(false);
		expect(isCdLegacy(new Uint8Array(63))).toBe(false);
	});

	it('leaves a validity field null when it is not a date', () => {
		const t = parseCdLegacy(build({ validFrom: '', validUntil: '' }));
		expect(t.issued).toBe('2014-07-01T04:59');
		expect(t.validFrom).toBeNull();
		expect(t.validUntil).toBeNull();
	});
});
