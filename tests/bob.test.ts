// SPDX-FileCopyrightText: 2026 ave
// SPDX-License-Identifier: MIT OR EUPL-1.2

/**
 * BoB tickets, the Swedish national standard.
 *
 * Every payload is assembled by `buildBob` from invented values. No field of
 * any real ticket appears here, including the participant ids and product
 * names, which are made up to look like the real ones without being them.
 */
import { describe, expect, it } from 'vitest';
import { zlibSync } from 'fflate';
import { parsePayload } from '../src/lib/tickets/parse.ts';
import { describeDuration, isBob, parseBob } from '../src/lib/tickets/bob/bob.ts';
import { decodeCbor } from '../src/lib/tickets/bob/cbor.ts';
import BobView from '../src/lib/components/BobView.svelte';
import { buildBob, bobClaim, CborFloat, encodeCbor, type Encodable } from './helpers/bob.ts';
import { renderedText } from './helpers/render.ts';

describe('CBOR', () => {
	it('round trips the types BoB uses', () => {
		const value = {
			n: 1000000,
			s: 'Skåne',
			b: new Uint8Array([1, 2, 3]),
			list: ['a', 24, 255, 256, 65536],
			nested: { yes: true, no: false, nothing: null }
		};
		expect(decodeCbor(encodeCbor(value))).toEqual(value);
	});

	it('rejects the forms the format does not use', () => {
		// indefinite length array, a tag, undefined and a one byte simple value
		expect(() => decodeCbor(new Uint8Array([0x9f, 0x01, 0xff]))).toThrow();
		expect(() => decodeCbor(new Uint8Array([0xc0, 0x61, 0x61]))).toThrow();
		expect(() => decodeCbor(new Uint8Array([0xf7]))).toThrow();
		expect(() => decodeCbor(new Uint8Array([0xf8, 0x20]))).toThrow();
	});

	it('reads floats at all three widths', () => {
		// 1.0, -2.5, the smallest subnormal (2^-24, read as the shortest
		// decimal that is still it) and infinity at half precision
		expect(decodeCbor(new Uint8Array([0xf9, 0x3c, 0x00]))).toBe(1);
		expect(decodeCbor(new Uint8Array([0xf9, 0xc1, 0x00]))).toBe(-2.5);
		expect(decodeCbor(new Uint8Array([0xf9, 0x00, 0x01]))).toBe(6e-8);
		expect(decodeCbor(new Uint8Array([0xf9, 0x7c, 0x00]))).toBe(Infinity);
		// the decimal that was meant, not the nearest single precision value
		expect(decodeCbor(encodeCbor(new CborFloat(32, 39.9)))).toBe(39.9);
		expect(decodeCbor(encodeCbor(new CborFloat(64, 0.1)))).toBe(0.1);
	});

	it('rejects trailing bytes and truncated items', () => {
		expect(() => decodeCbor(new Uint8Array([0x01, 0x02]))).toThrow(/trailing/);
		expect(() => decodeCbor(new Uint8Array([0x43, 0x01]))).toThrow();
	});

	it('refuses a length that would allocate more than a barcode holds', () => {
		// an array claiming four billion entries, with nothing after it
		expect(() => decodeCbor(new Uint8Array([0x9a, 0xff, 0xff, 0xff, 0xff]))).toThrow(/range/);
	});
});

describe('BoB detection', () => {
	it('accepts a well formed ticket', () => {
		expect(isBob(buildBob())).toBe(true);
	});

	it('rejects the container uncompressed', () => {
		expect(isBob(buildBob({ raw: true }))).toBe(false);
	});

	it('rejects an unknown container version', () => {
		expect(isBob(buildBob({ containerVersion: '2' }))).toBe(false);
	});

	it('reads the version as CBOR text inside the byte string', () => {
		// h'6131' is the CBOR text "1", not the ASCII "a1"
		expect(encodeCbor('1')).toEqual(new Uint8Array([0x61, 0x31]));
		expect(parseBob(buildBob()).containerVersion).toBe('1');
	});

	it('accepts the version written as plain text', () => {
		expect(parseBob(buildBob({ versionAsText: true })).containerVersion).toBe('1');
	});

	it('rejects zlib that is not a BoB container', () => {
		expect(isBob(zlibSync(encodeCbor({ hello: 'world' })))).toBe(false);
		expect(isBob(zlibSync(new Uint8Array(64)))).toBe(false);
	});

	it('accepts a ticket with no device signature layer', () => {
		expect(isBob(buildBob({ device: null }))).toBe(true);
	});

	it('rejects a layer whose header names neither an issuer nor a device', () => {
		const single = encodeCbor({
			v: encodeCbor('1'),
			p: encodeCbor([encodeCbor({ alg: 'ES256' }), encodeCbor({ x: 1 }), new Uint8Array(64)])
		});
		expect(isBob(zlibSync(single))).toBe(false);
	});

	it('rejects a header that claims to be both layers', () => {
		expect(isBob(buildBob({ device: null, issuer: { did: 'VEVTVA' } }))).toBe(false);
		expect(isBob(buildBob({ device: { iid: '99' } }))).toBe(false);
	});

	it('rejects short and empty payloads', () => {
		expect(isBob(new Uint8Array(0))).toBe(false);
		expect(isBob(new Uint8Array([0x78, 0x9c]))).toBe(false);
	});
});

describe('BoB parsing', () => {
	it('reads both signature layers', () => {
		const ticket = parseBob(buildBob());
		expect(ticket.containerVersion).toBe('1');
		expect(ticket.issuer.algorithm).toBe('ES256');
		expect(ticket.issuer.issuerId).toBe('99');
		expect(ticket.issuer.expires).toBe('2030-04-01T00:00:00Z');
		expect(ticket.device?.algorithm).toBe('HS256-128');
		expect(ticket.device?.signedAt).toBe('2030-01-01T09:00:00Z');
		// sixteen bytes of HMAC against sixty-four of ECDSA
		expect(ticket.device?.signature).toHaveLength(32);
		expect(ticket.issuer.signature).toHaveLength(128);
	});

	it('reads a ticket whose outer layer is the issuer signature', () => {
		const ticket = parseBob(buildBob({ device: null }));
		expect(ticket.device).toBeNull();
		expect(ticket.issuer.algorithm).toBe('ES256');
		expect(ticket.issuer.issuerId).toBe('99');
		expect(ticket.claims[0].ticketId).toBe('TEST001');
	});

	it('reads the optional header fields of both layers', () => {
		const ticket = parseBob(
			buildBob({
				issuer: {
					nbf: '20300301T000000Z',
					tpk: { kty: 'EC', crv: 'P-256', x: 'eA', y: 'eQ' }
				},
				device: { prx: 'beacon', loc: '55.6,13.0', ua: 7 }
			})
		);
		expect(ticket.issuer.notBefore).toBe('2030-03-01T00:00:00Z');
		expect(ticket.issuer.tokenPublicKey).toEqual({ kty: 'EC', crv: 'P-256', x: 'eA', y: 'eQ' });
		expect(ticket.issuer.deviceSignatureProvider).toBe('99');
		expect(ticket.issuer.keyId).toBe('TestKeyId1');
		expect(ticket.device?.proximity).toBe('beacon');
		expect(ticket.device?.location).toBe('55.6,13.0');
		// ua is a number in MTS1, and read as text like the rest
		expect(ticket.device?.userAgent).toBe('7');
		expect(ticket.device?.deviceId).toBe('VEVTVERFVklDRQ');
		expect(ticket.device?.appId).toBe('99');
	});

	it('reads numbers where the header has text', () => {
		const ticket = parseBob(buildBob({ issuer: { miv: 7, iid: 99 }, device: null }));
		expect(ticket.issuer.miv).toBe('7');
		expect(ticket.issuer.issuerId).toBe('99');
		expect(ticket.issuer.tokenPublicKey).toBeNull();
		expect(ticket.issuer.notBefore).toBeNull();
	});

	it('reads the definition versions written as numbers', () => {
		const claim = { ...(bobClaim() as object), c_vn: 5, c_vm: 21, c_vt: 1 };
		const [read] = parseBob(buildBob({ claims: [claim] })).claims;
		expect(read.definitionVersions).toEqual({ c_vn: '5', c_vm: '21', c_vt: '1' });
	});

	it('widens an offset along with the rest of the timestamp', () => {
		const ticket = parseBob(buildBob({ issuer: { exp: '20300401T020000+0200' } }));
		expect(ticket.issuer.expires).toBe('2030-04-01T02:00:00+02:00');
	});

	it('reads the ticket id, travellers and validity', () => {
		const [claim] = parseBob(
			buildBob({
				claims: [
					bobClaim({
						ticketId: 'ABC1234',
						passengers: [
							['a', '2'],
							['c', '1']
						],
						condition: '99:@20300715T1030Z/20300716T1030Z & #day_pass'
					})
				]
			})
		).claims;
		expect(claim.participantId).toBe('99');
		expect(claim.ticketId).toBe('ABC1234');
		expect(claim.passengers.map((p) => [p.category, p.count])).toEqual([
			['a', '2'],
			['c', '1']
		]);
		expect(claim.condition?.validFrom).toBe('2030-07-15T10:30Z');
		expect(claim.condition?.validUntil).toBe('2030-07-16T10:30Z');
		expect(claim.condition?.names).toEqual(['day_pass']);
		expect(claim.definitionVersions).toEqual({ c_vn: '1', c_vm: '1', c_vt: '1' });
	});

	it('reads the coordinated metadata entries', () => {
		const metadata: Encodable[] = [
			{ tid: 'ABC1234' },
			{ toi: '20300101T0915Z' },
			{ sov: '20300102T0000Z' },
			{ toa: '20300102T0812Z' },
			{ rvl: 'PT90M' },
			{ far: { amt: 3900, vat: 6, cur: 'SEK' } },
			{ pds: ['12', 1365] },
			{ pln: 'sv-SE' },
			{ tri: 'VFJBVkVMTEVS' },
			{
				tpc: [
					{
						cat: 'a',
						tra: 2,
						cls: '2',
						trs: ['T1', 'T2'],
						trn: ['Test Person', 'Other Person'],
						sts: ['5:12', '5:13']
					},
					{ cat: 'c', tra: '1' }
				]
			},
			{ p_zz: 'private' }
		];
		const claim = { ...(bobClaim() as object), c_md: metadata };
		const [read] = parseBob(buildBob({ claims: [claim] })).claims;
		expect(read.ticketId).toBe('ABC1234');
		expect(read.issuedAt).toBe('2030-01-01T09:15Z');
		expect(read.validFrom).toBe('2030-01-02T00:00Z');
		expect(read.activatedAt).toBe('2030-01-02T08:12Z');
		expect(read.relativeValidity).toBe('PT90M');
		expect(read.fare).toEqual({ amount: '3900', vat: '6', currency: 'SEK' });
		expect(read.productIds).toEqual(['12', '1365']);
		expect(read.language).toBe('sv-SE');
		expect(read.travellerId).toBe('VFJBVkVMTEVS');
		expect(read.passengers).toEqual([
			{
				category: 'a',
				count: '2',
				travelClass: '2',
				travellerIds: ['T1', 'T2'],
				travellerNames: ['Test Person', 'Other Person'],
				seats: ['5:12', '5:13']
			},
			{
				category: 'c',
				count: '1',
				travelClass: null,
				travellerIds: [],
				travellerNames: [],
				seats: []
			}
		]);
		expect(read.other).toEqual({ p_zz: 'private' });
	});

	it('spells a relative validity out', () => {
		expect(describeDuration('PT90M')).toBe('90 minutes');
		expect(describeDuration('P1DT2H')).toBe('1 day 2 hours');
		expect(describeDuration('P1M')).toBe('1 month');
		expect(describeDuration('PT1H30M')).toBe('1 hour 30 minutes');
		expect(describeDuration('P')).toBe('P');
		expect(describeDuration('P1DT')).toBe('P1DT');
		expect(describeDuration('soon')).toBe('soon');
	});

	it('keeps the travel condition whole whatever it reads out of it', () => {
		const raw = '99:@20300715T1030Z/20300716T1030Z & 99:zone:[1,5,7] & (#a | #b)';
		const [claim] = parseBob(buildBob({ claims: [bobClaim({ condition: raw })] })).claims;
		expect(claim.condition?.raw).toBe(raw);
		expect(claim.condition?.names).toEqual(['a', 'b']);
	});

	it('leaves the validity unset when a negation could invert it', () => {
		const [claim] = parseBob(
			buildBob({ claims: [bobClaim({ condition: '99:! @20300715T1030Z/20300716T1030Z' })] })
		).claims;
		expect(claim.condition?.validFrom).toBeNull();
		expect(claim.condition?.validUntil).toBeNull();
	});

	it('stops the interval at the end of the temporal token', () => {
		const [claim] = parseBob(
			buildBob({ claims: [bobClaim({ condition: '99:@20300715T1030Z/20300716T1030Z&#a' })] })
		).claims;
		expect(claim.condition?.validUntil).toBe('2030-07-16T10:30Z');
		expect(claim.condition?.names).toEqual(['a']);
	});

	it('reads an interval inside the expression only when the whole requires it', () => {
		const read = (condition: string) =>
			parseBob(buildBob({ claims: [bobClaim({ condition })] })).claims[0].condition;
		// one of two alternatives, at the top level or as a second statement
		expect(read('99:@20300715T1030Z/20300716T1030Z | #a')?.validFrom).toBeNull();
		expect(read('99:#a; 99:@20300715T1030Z/20300716T1030Z')?.validFrom).toBeNull();
		// inside a group, which may itself be an alternative
		expect(read('99:#a & (@20300715T1030Z/20300716T1030Z | #b)')?.validFrom).toBeNull();
		// a negated group elsewhere does not touch it
		const kept = read('99:@20300715T1030Z/20300716T1030Z & !(#a | #b)');
		expect(kept?.validFrom).toBe('2030-07-15T10:30Z');
		// two intervals, whose overlap is the validity
		expect(read('99:@20300715T1030Z/20300716T1030Z & @20300701/20300801')?.validFrom).toBeNull();
		// a recurrence is a pattern, not an interval
		expect(read('99:@R/20300101T1800/P1W/PT6H & #a')?.validFrom).toBeNull();
	});

	it('leaves a duration endpoint unset rather than reading it as a date', () => {
		const [claim] = parseBob(
			buildBob({ claims: [bobClaim({ condition: '99:@P7M/20300618T0000Z' })] })
		).claims;
		expect(claim.condition?.validFrom).toBeNull();
		expect(claim.condition?.validUntil).toBe('2030-06-18T00:00Z');
	});

	it('reads several tickets out of one barcode', () => {
		const ticket = parseBob(
			buildBob({ claims: [bobClaim({ ticketId: 'ONE1111' }), bobClaim({ ticketId: 'TWO2222' })] })
		);
		expect(ticket.claims.map((c) => c.ticketId)).toEqual(['ONE1111', 'TWO2222']);
	});

	it('carries unmapped claim keys through rather than dropping them', () => {
		const [claim] = parseBob(
			buildBob({ claims: [{ ...(bobClaim() as object), c_zz: 'unknown' }] })
		).claims;
		expect(claim.other).toEqual({ c_zz: 'unknown' });
	});

	it('survives a claim with no metadata at all', () => {
		const [claim] = parseBob(buildBob({ claims: [{ c_tc: '99:#anytime' }] })).claims;
		expect(claim.ticketId).toBeNull();
		expect(claim.passengers).toEqual([]);
		expect(claim.condition?.names).toEqual(['anytime']);
	});

	it('reads a fare written as a float at any width', () => {
		// 39.9 at half precision is 39.90625, the nearest value it holds
		const widths: [string, Encodable][] = [
			['half', new CborFloat(16, 0x50fd)],
			['single', new CborFloat(32, 39.9)],
			['double', new CborFloat(64, 39.9)]
		];
		for (const [width, amt] of widths) {
			const far = { amt, vat: new CborFloat(32, 12.5), cur: 'SEK' };
			const claim = { ...(bobClaim() as object), c_md: [{ far }] };
			const payload = buildBob({ claims: [claim] });
			expect(isBob(payload), width).toBe(true);
			const [read] = parseBob(payload).claims;
			expect(read.fare, width).toEqual({ amount: '39.9', vat: '12.5', currency: 'SEK' });
			const body = renderedText(BobView, { ticket: parseBob(payload) });
			expect(body, width).toContain('39.90 SEK, VAT 12.5');
		}
	});
});

describe('BoB dispatch', () => {
	it('is picked up by the top level parser', () => {
		const container = parsePayload(buildBob());
		expect(container.kind).toBe('bob');
		if (container.kind !== 'bob') throw new Error('unreachable');
		expect(container.ticket.claims[0].ticketId).toBe('TEST001');
	});

	it('does not swallow a payload that merely inflates', () => {
		expect(parsePayload(zlibSync(new TextEncoder().encode('not a ticket'))).kind).not.toBe('bob');
	});
});
