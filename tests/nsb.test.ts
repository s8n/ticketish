// SPDX-FileCopyrightText: 2026 ave
// SPDX-License-Identifier: MIT OR EUPL-1.2

/**
 * NSB tickets, of which the departure and arrival are placed.
 *
 * Payloads come from the `build` helper below, which writes the signature and
 * the two dated times into an otherwise empty record. No value from a real ticket
 * appears here.
 */
import { describe, expect, it } from 'vitest';
import { parsePayload } from '../src/lib/tickets/parse.ts';
import { UNIDENTIFIED, isNsb, parseNsb } from '../src/lib/tickets/nsb/nsb.ts';
import { BitWriter } from './helpers/build.ts';

const MAGIC = [0xe0, 0x00, 0x80, 0x01, 0x5f];

/** Minutes since midnight, as the eleven bit field the record uses. */
const minutes = (hhmm: string) => {
	const [h, m] = hhmm.split(':').map(Number);
	return h * 60 + m;
};

/** Days since 1 January 1997, as the fourteen bit field the record uses. */
const days = (iso: string) => (Date.parse(iso) - Date.UTC(1997, 0, 1)) / 86_400_000;

/** Base64 of a record carrying the signature and the two dated times. */
function build({
	departureDate = '2020-05-04',
	departure = '11:50',
	arrivalDate = '2020-05-04',
	arrival = '12:35',
	bytes = 103,
	magic = MAGIC
} = {}): Uint8Array {
	const w = new BitWriter();
	for (const b of magic) w.int(b, 8);
	w.padTo(266).int(days(departureDate), 14).int(departure ? minutes(departure) : 0, 11);
	w.padTo(291).int(days(arrivalDate), 14).int(arrival ? minutes(arrival) : 0, 11);
	const body = w.bytes(bytes);
	const b64 = Buffer.from(body).toString('base64').replace(/=+$/, '');
	return new TextEncoder().encode(b64);
}

describe('NSB tickets', () => {
	it('reads the departure and arrival, each a day and a time', () => {
		const c = parsePayload(build({ departure: '13:01', arrival: '14:59' }));
		expect(c.kind).toBe('nsb');
		if (c.kind !== 'nsb') return;

		expect(c.ticket.departureDate).toBe('2020-05-04');
		expect(c.ticket.departure).toBe('13:01');
		expect(c.ticket.arrivalDate).toBe('2020-05-04');
		expect(c.ticket.arrival).toBe('14:59');
	});

	it('counts days from 1 January 1997, past midnight and across years', () => {
		const t = parseNsb(
			build({ departureDate: '2031-12-31', departure: '23:10', arrivalDate: '2032-01-01', arrival: '00:40' })
		);
		expect(t.departureDate).toBe('2031-12-31');
		expect(t.arrivalDate).toBe('2032-01-01');
		expect(parseNsb(build({ departureDate: '1997-01-01' })).departureDate).toBe('1997-01-01');
	});

	it('lists every bit no field reads, exactly once', () => {
		// the signature and the two dated times
		const read: [number, number][] = [[0, 40], [266, 291], [291, 316]];
		for (const bytes of [103, 123]) {
			const t = parseNsb(build({ bytes }));
			const seen = new Array(bytes * 8).fill(0);
			for (const [s, e] of [...read, ...t.unidentified.map((f) => [f.start, f.end])])
				for (let i = s; i < e; i++) seen[i]++;
			expect(seen.every((n) => n === 1)).toBe(true);
			expect(t.unidentified).toHaveLength(UNIDENTIFIED.length + 1);
		}
	});

	it('holds a time past the ten bit ceiling, which is why the field is eleven', () => {
		// 17:55 is 1075 minutes, which does not fit in ten bits
		const t = parseNsb(build({ departure: '17:55', arrival: '06:51' }));
		expect(t.departure).toBe('17:55');
		expect(t.arrival).toBe('06:51');
	});

	it('reads midnight and the last minute of the day', () => {
		const t = parseNsb(build({ departure: '00:00', arrival: '23:59' }));
		expect(t.departure).toBe('00:00');
		expect(t.arrival).toBe('23:59');
	});

	it('keeps the payload it cannot read', () => {
		const t = parseNsb(build({ bytes: 123 }));
		expect(t.byteLength).toBe(123);
		expect(t.bodyHex).toHaveLength(123 * 2);
		expect(t.bodyHex.startsWith('e00080015f')).toBe(true);
	});

	it('rejects anything without the signature', () => {
		expect(isNsb(build())).toBe(true);

		expect(isNsb(build({ magic: [0xe0, 0x00, 0x80, 0x01, 0x60] }))).toBe(false);
		expect(isNsb(build({ magic: [0, 0, 0, 0, 0] }))).toBe(false);
		// too short to be one of these records
		expect(isNsb(build({ bytes: 80 }))).toBe(false);
	});

	it('rejects text that is not base64 at all', () => {
		expect(isNsb(new TextEncoder().encode('#UT01' + 'x'.repeat(200)))).toBe(false);
		expect(isNsb(new TextEncoder().encode('not base64! '.repeat(20)))).toBe(false);
		// binary payloads are not this format either
		expect(isNsb(new Uint8Array(200))).toBe(false);
	});

	it('does not swallow the other base64 shaped payloads', () => {
		// plain base64 of the right length but the wrong signature
		const other = Buffer.from(new Uint8Array(120).fill(0x41)).toString('base64');
		expect(isNsb(new TextEncoder().encode(other))).toBe(false);
	});
});
