// SPDX-FileCopyrightText: 2026 ave
// SPDX-License-Identifier: MIT OR EUPL-1.2

/**
 * Renfe barcodes: fixed width printable ASCII, "~" padded, ending in a base64
 * signature. The payloads are built by the test.
 */
import { describe, expect, it } from 'vitest';
import { parsePayload } from '../src/lib/tickets/parse.ts';
import { isSsb } from '../src/lib/tickets/ssb/ssb.ts';
import { ascii, renfeAztec as aztec, renfeBlockB as blockB } from './helpers/renfe.ts';
import { parseRenfe } from '../src/lib/tickets/renfe/renfe.ts';

describe('Renfe tickets', () => {
	it('parses the long Aztec form', () => {
		const c = parsePayload(aztec());
		expect(c.kind).toBe('renfe');
		if (c.kind !== 'renfe') return;
		expect(c.ticket.variant).toBe('aztec');
		expect(c.ticket.ticketNumber).toBe('7250000000001');
		expect(c.ticket.companyCode).toBe('1071');
		expect(c.ticket.trainNumber).toBe('4321');
		expect(c.ticket.departureDate).toBe('2024-05-19');
		expect(c.ticket.departureTime).toBe('11:00');
		expect(c.ticket.originCode).toBe('4040');
		expect(c.ticket.destinationCode).toBe('51003');
		expect(c.ticket.coach).toBe('5');
		expect(c.ticket.seat).toBe('12A');
		expect(c.ticket.bookingReference).toBe('TESTAB');
		expect(c.ticket.combinadoCercanias).toBe('QX7TZ');
		expect(c.ticket.combinedTicket).toBe('00');
		// all zeros is no intermediate station
		expect(c.ticket.viaCode).toBeUndefined();
		expect(c.ticket.signature).toMatch(/^bm90/);
	});

	it('reads the intermediate station', () => {
		const t = parseRenfe(aztec({ via: '0037200' }));
		expect(t.viaCode).toBe('37200');
	});

	it('reads the operator block as Renfe\'s only under Renfe\'s code', () => {
		const t = parseRenfe(aztec({ company: '09999' }));
		expect(t.companyCode).toBe('9999');
		// the head is common to every operator, the block after it is not
		expect(t.trainNumber).toBe('4321');
		expect(t.originCode).toBe('4040');
		expect(t.bookingReference).toBe('');
		expect(t.combinadoCercanias).toBe('');
	});

	it('does not take a payload whose date is not one for a Renfe ticket', () => {
		// the date is part of how the format is recognised, the way a missing
		// one already is, so 30 February is a reason to look elsewhere
		expect(parsePayload(aztec({ date: '30/02/2024' })).kind).not.toBe('renfe');
		expect(parsePayload(ascii(blockB({ date: '30/02/2024' }))).kind).not.toBe('renfe');
	});

	it('refuses to parse what the detector would not claim', () => {
		// long enough, but no ticket number and date where the long form has them
		expect(() => parseRenfe(ascii('X'.repeat(160)))).toThrow(/not a Renfe barcode/);
		expect(() => parseRenfe(new Uint8Array([0x01, 0x02]))).toThrow(/not a Renfe barcode/);
	});

	it('parses the short QR form on its own', () => {
		const c = parsePayload(ascii(blockB()));
		expect(c.kind).toBe('renfe');
		if (c.kind !== 'renfe') return;
		expect(c.ticket.variant).toBe('qr');
		expect(c.ticket.trainNumber).toBe('4321');
		expect(c.ticket.departureDate).toBe('2024-05-19');
		expect(c.ticket.coach).toBe('5');
		expect(c.ticket.seat).toBe('12A');
		expect(c.ticket.bookingReference).toBe('TESTAB');
		expect(c.ticket.combinadoCercanias).toBe('QX7TZ');
		// five digit station codes, as in the long form without its "00"
		expect(c.ticket.originCode).toBe('4040');
		expect(c.ticket.destinationCode).toBe('51003');
		// the short form carries no time
		expect(c.ticket.departureTime).toBeUndefined();
	});

	it('reads the short form without a Combinado Cercanías code', () => {
		const payload = blockB({ code: '' });
		expect(payload).toHaveLength(49);
		const c = parsePayload(ascii(payload));
		expect(c.kind).toBe('renfe');
		if (c.kind !== 'renfe') return;
		expect(c.ticket.bookingReference).toBe('TESTAB');
		expect(c.ticket.combinadoCercanias).toBe('');
		expect(c.ticket.destinationCode).toBe('51003');
	});

	it('does not take a 56 character short form without its separator', () => {
		const payload = blockB().replace('..', '--');
		expect(parsePayload(ascii(payload)).kind).not.toBe('renfe');
	});

	it('reads the signature at its offset, without the "~" padding', () => {
		const payload = aztec();
		expect(payload).toHaveLength(516);
		const t = parseRenfe(payload);
		expect(t.signature?.startsWith('bm90IG')).toBe(true);
		expect(t.signature).toHaveLength(64);
	});

	it('lists every character no field reads, exactly once', () => {
		// what the parser reads of the long form: the common head, Renfe's
		// block and the signature
		const long: [number, number][] = [
			[0, 13], [13, 18], [18, 23], [23, 33], [33, 38], [38, 45], [45, 52], [52, 55],
			[55, 58], [58, 60], [60, 67],
			[100, 113], [113, 118], [118, 123], [123, 129], [129, 134], [134, 137], [137, 140],
			[143, 149], [149, 151], [151, 156], [416, 516]
		];
		// "0" filling, ADIF's reserved run and the rest of the operator's
		// block, which is listed where it holds anything else
		const filling: [number, number][] = [[67, 100], [156, 416]];
		const short: [number, number][] = [
			[0, 13], [13, 18], [18, 23], [23, 29], [29, 34], [34, 37], [37, 40], [43, 49],
			[49, 51], [51, 56]
		];
		for (const [payload, read] of [
			[aztec(), [...long, ...filling]],
			[ascii(blockB()), short]
		] as const) {
			const t = parseRenfe(payload);
			const seen = new Array(payload.length).fill(0);
			for (const [s, e] of [...read, ...t.unidentified.map((f) => [f.start, f.end])])
				for (let i = s; i < e; i++) seen[i]++;
			expect(seen.every((n) => n === 1)).toBe(true);
		}
	});

	it('shows the unread characters after the seat as they are', () => {
		const [short] = parseRenfe(ascii(blockB())).unidentified;
		expect(short).toMatchObject({ unit: 'char', start: 40, end: 43, raw: '020' });
		const [long] = parseRenfe(aztec()).unidentified;
		expect(long).toMatchObject({ start: 140, end: 143, raw: '020' });
	});

	it('lists the filling after Renfe\'s block only where it is not filling', () => {
		const payload = aztec();
		payload[300] = 0x31;
		const t = parseRenfe(payload);
		expect(t.unidentified.map((f) => [f.start, f.end])).toEqual([[140, 143], [156, 416]]);
	});

	it('lists ADIF\'s reserved run only where it is not filling', () => {
		const payload = aztec();
		payload[80] = 0x31;
		const t = parseRenfe(payload);
		expect(t.unidentified.map((f) => [f.start, f.end])).toEqual([[67, 100], [140, 143]]);
		expect(t.unidentified[0].hint).toMatch(/Reserved for ADIF/);
	});

	it('says why a block under Renfe\'s code is not read', () => {
		const payload = aztec();
		// a date Renfe's block cannot hold
		payload.set(new TextEncoder().encode('999999'), 123);
		const t = parseRenfe(payload);
		expect(t.bookingReference).toBe('');
		expect(t.unidentified.map((f) => [f.start, f.end])).toEqual([[100, 416]]);
		expect(t.unidentified[0].hint).toMatch(/under Renfe's code but not laid out/);
	});

	it('lists another operator\'s whole block as unread', () => {
		const t = parseRenfe(aztec({ company: '09999' }));
		expect(t.unidentified.map((f) => [f.start, f.end])).toEqual([[100, 416]]);
	});

	it('is not mistaken for an SSB barcode', () => {
		const payload = aztec();
		// ASCII "7" has a high nibble of 3, which reads as an SSB version
		expect((payload[0] >> 4) & 0x0f).toBe(3);
		expect(isSsb(payload)).toBe(false);
	});
});
