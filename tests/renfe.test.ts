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

	it('is not mistaken for an SSB barcode', () => {
		const payload = aztec();
		// ASCII "7" has a high nibble of 3, which reads as an SSB version
		expect((payload[0] >> 4) & 0x0f).toBe(3);
		expect(isSsb(payload)).toBe(false);
	});
});
