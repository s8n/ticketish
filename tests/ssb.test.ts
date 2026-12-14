// SPDX-FileCopyrightText: 2026 ave
// SPDX-License-Identifier: MIT OR EUPL-1.2

/**
 * SSB: bit-packed UIC barcodes, here the NS Keycard record. The payloads are
 * built by the test.
 */
import { describe, expect, it } from 'vitest';
import { parsePayload } from '../src/lib/tickets/parse.ts';
import { parseSsb, isSsb, passCountryName } from '../src/lib/tickets/ssb/ssb.ts';
import { BitWriter } from './helpers/build.ts';

/** Envelope: version, issuer, key id, ticket type, then the body. */
function ssb(issuerRics: number, ticketType: number, body: (w: BitWriter) => void): Uint8Array {
	const w = new BitWriter();
	w.int(3, 4).int(issuerRics, 14).int(1, 4).int(ticketType, 5);
	body(w);
	// 114 bytes total, the last 56 of which are the signature
	return w.padTo(58 * 8).bytes(114);
}

/** NS Keycard body, which starts right after the 27 bit envelope header. */
function keycard({
	adults = 1,
	children = 0,
	specimen = false,
	travelClass = 2,
	cardId = 'KEYCARD001',
	yearDigit = 4,
	issuingDay = 100,
	product = 1,
	version = 0,
	startOffset = 0,
	endOffset = 30,
	travelDays = 0,
	extra = '',
	station = 0
} = {}) {
	return (w: BitWriter) => {
		w.int(adults, 7);
		w.int(children, 7);
		w.bool(!specimen); // inverted on this record
		w.int(travelClass, 6);
		w.str6(cardId, 14); // bits 21..105, 6 bit chars offset by 0x20
		w.int(yearDigit, 4);
		w.int(issuingDay, 9);
		w.int(product, 7);
		w.int(version, 4);
		w.int(startOffset, 9);
		w.int(endOffset, 12);
		w.int(travelDays, 7);
		w.str6(extra, 35); // bits 157..367
		w.int(station, 17);
	};
}

/**
 * ČD OneTicket body, ticket type 24. Bits run adults, children, specimen,
 * class, SJT number, year, issuing day, return flag, validity, the station
 * flag, two stations as ČD numbers with a check digit, the inspection flags
 * and the free text.
 */
function oneTicket({
	adults = 1,
	children = 0,
	specimen = false,
	travelClass = 2,
	sjt = 'CD00000A0AA0A0',
	yearDigit = 4,
	issuingDay = 100,
	returnIncluded = false,
	startOffset = 0,
	endOffset = 1,
	from = 123450,
	to = 678904,
	flags = 0x0080,
	extra = 'V=1C=100',
	sjtTimestamp = 0
} = {}) {
	return (w: BitWriter) => {
		w.int(adults, 7);
		w.int(children, 7);
		w.bool(specimen);
		w.int(travelClass, 6);
		w.str6(sjt, 14); // bits 21..105
		w.int(yearDigit, 4);
		w.int(issuingDay, 9);
		w.bool(returnIncluded); // bit 118
		w.int(startOffset, 9); // bits 119..128
		w.int(endOffset, 9); // bits 128..137
		w.bool(false); // bit 137
		w.int(from, 30); // bits 138..168
		w.int(to, 30); // bits 168..198
		w.int(flags, 14); // bits 198..212
		w.str6(extra, 35); // bits 212..422
		w.int(sjtTimestamp, 12); // bits 422..434
	};
}

/**
 * Non-reservation body, ticket type 2. The station block is written as two
 * raw 30 bit values so a test can put either text or a UIC code there, which
 * is the thing that distinguishes the issuers.
 */
function nonReservation({
	adults = 1,
	children = 0,
	specimen = false,
	travelClass = 2,
	pnr = '000000000000',
	yearDigit = 4,
	issuingDay = 100,
	returnIncluded = false,
	startOffset = 0,
	endOffset = 0,
	stationFlag = true,
	from = 0,
	to = 0,
	informationMessage = 0,
	extra = '',
	open = null as ((w: BitWriter) => void) | null
} = {}) {
	return (w: BitWriter) => {
		w.int(adults, 7);
		w.int(children, 7);
		w.bool(specimen);
		w.int(travelClass, 6);
		w.str6(pnr, 14); // bits 21..105
		w.int(yearDigit, 4);
		w.int(issuingDay, 9);
		w.bool(returnIncluded); // bit 118
		w.int(startOffset, 9); // bits 119..128
		w.int(endOffset, 9); // bits 128..137
		w.bool(stationFlag); // bit 137
		w.int(from, 30); // bits 138..168
		w.int(to, 30); // bits 168..198
		w.int(informationMessage, 14); // bits 198..212
		// bits 212..434, open text unless the test writes its own
		if (open) open(w);
		else w.str6(extra, 37);
	};
}

/** SNCF's binary fields, where the record has its open text. */
function sncfOpen({
	network = 250001,
	provider = 2,
	tariff = 'AB12',
	via = 0,
	zones = [] as number[],
	price = 1234,
	payment = 0,
	channel = '01',
	km = 42,
	terminal = '7',
	constrained = true
} = {}) {
	return (w: BitWriter) => {
		w.int(network, 24).int(provider, 8).str6(tariff, 4).int(via, 28);
		// a 64 bit map, zone 1 in the lowest bit
		for (let zone = 64; zone >= 1; zone--) w.bool(zones.includes(zone));
		w.int(price, 16).int(payment, 11).str6(channel, 2).int(km, 16);
		w.str6(terminal.padStart(3, ' '), 3).bool(constrained);
	};
}

const CD_RICS = 1154;
const SNCF_RICS = 1187;
/** Arriva vlaky, which issues the same OneTicket record as ČD does. */
const ARRIVA_RICS = 3189;

const NS_RICS = 1184;
const REFERENCE = new Date('2024-06-01T00:00:00Z');

describe('SSB envelope', () => {
	it('recognises a bit-packed payload and rejects printable ASCII', () => {
		const payload = ssb(NS_RICS, 21, keycard());
		expect(isSsb(payload)).toBe(true);
		// a Renfe barcode is all printable ASCII whose first byte looks like a
		// version, which must not be mistaken for SSB
		expect(isSsb(new Uint8Array([...'7'.repeat(200)].map((c) => c.charCodeAt(0))))).toBe(false);
	});

	it('reads envelope fields', () => {
		const e = parseSsb(ssb(NS_RICS, 21, keycard()), REFERENCE);
		expect(e.version).toBe(3);
		expect(e.issuerRics).toBe(NS_RICS);
		expect(e.keyId).toBe(1);
		expect(e.ticketType).toBe(21);
		expect(e.ticketTypeName).toBe('NS Keycard');
	});

	it('reports ticket types it does not decode', () => {
		const e = parseSsb(ssb(NS_RICS, 17, keycard()), REFERENCE);
		expect(e.data).toBeNull();
		expect(e.unsupported).toMatch(/not decoded/);
		expect(e.bodyHex.length).toBeGreaterThan(0);
	});
});

describe('NS Keycard record', () => {
	it('decodes the card', () => {
		const e = parseSsb(
			ssb(NS_RICS, 21, keycard({ cardId: 'KEYCARD001', adults: 2, product: 4, station: 123 })),
			REFERENCE
		);
		const k = e.data;
		expect(k?.kind).toBe('ns-keycard');
		if (k?.kind !== 'ns-keycard') return;
		expect(k.cardId).toBe('KEYCARD001');
		expect(k.numAdults).toBe(2);
		expect(k.numChildren).toBe(0);
		expect(k.productCode).toBe(4);
		expect(k.productName).toBe('Dagpas');
		expect(k.stationUic).toBe(8400000 + 123);
		expect(k.specimen).toBe(false);
	});

	it('resolves the single year digit against the reference date', () => {
		// digit 4 with a 2024 reference means 2024, never a future year
		const e = parseSsb(ssb(NS_RICS, 21, keycard({ yearDigit: 4, issuingDay: 100 })), REFERENCE);
		if (e.data?.kind !== 'ns-keycard') return;
		expect(e.data.issuingDate).toBe('2024-04-09');
		expect(e.data.validityStart).toBe('2024-04-09');
		expect(e.data.validityEnd).toBe('2024-05-09');

		// digit 9 cannot mean 2029 when the reference is 2024
		const older = parseSsb(ssb(NS_RICS, 21, keycard({ yearDigit: 9, issuingDay: 1 })), REFERENCE);
		if (older.data?.kind !== 'ns-keycard') return;
		expect(older.data.issuingDate.startsWith('2019')).toBe(true);
	});

	it('inverts the specimen bit, unlike other SSB records', () => {
		const real = parseSsb(ssb(NS_RICS, 21, keycard({ specimen: false })), REFERENCE);
		const specimen = parseSsb(ssb(NS_RICS, 21, keycard({ specimen: true })), REFERENCE);
		expect(real.data?.kind === 'ns-keycard' && real.data.specimen).toBe(false);
		expect(specimen.data?.kind === 'ns-keycard' && specimen.data.specimen).toBe(true);
	});

	it('lists every body bit no field reads, exactly once', () => {
		const e = parseSsb(ssb(NS_RICS, 21, keycard()), REFERENCE);
		if (e.data?.kind !== 'ns-keycard') throw new Error('not a keycard');
		// adults .. card id .. issuing day, product, version, validity, travel
		// days, the text and the station
		const read: [number, number][] = [
			[0, 7], [7, 14], [14, 15], [15, 21], [21, 105], [105, 109], [109, 118],
			[118, 125], [125, 129], [129, 138], [138, 150], [150, 157], [157, 367], [367, 384]
		];
		// 58 bytes before the signature, less the 27 bit header
		const seen = new Array(58 * 8 - 27).fill(0);
		for (const [s, end] of [...read, ...e.data.unidentified.map((f) => [f.start, f.end])])
			for (let i = s; i < end; i++) seen[i]++;
		expect(seen.every((n) => n === 1)).toBe(true);
	});

	it('is reached through the format dispatcher', () => {
		const container = parsePayload(ssb(NS_RICS, 21, keycard()));
		expect(container.kind).toBe('ssb');
	});
});

describe('ČD OneTicket record (SSB type 24)', () => {
	it('reads the fields the ticket face also prints', () => {
		const c = parsePayload(
			ssb(CD_RICS, 24, oneTicket({ sjt: 'CD00123A4BC5D6', yearDigit: 4, issuingDay: 153 }))
		);
		expect(c.kind).toBe('ssb');
		if (c.kind !== 'ssb') return;

		expect(c.envelope.ticketType).toBe(24);
		expect(c.envelope.ticketTypeName).toBe('ČD OneTicket');
		const r = c.envelope.data;
		expect(r?.kind).toBe('cd-oneticket');
		if (r?.kind !== 'cd-oneticket') return;

		// the PNR field carries the SJT number printed on the face
		expect(r.pnr).toBe('CD00123A4BC5D6');
		expect(r.numAdults).toBe(1);
		expect(r.travelClass).toBe(2);
		expect(r.issuingDate).toBe('2024-06-01');
	});

	it('dates validity from the issuing day, as the other SSB records do', () => {
		const e = parseSsb(
			ssb(CD_RICS, 24, oneTicket({ yearDigit: 4, issuingDay: 153, startOffset: 0, endOffset: 1 })),
			REFERENCE
		);
		const r = e.data;
		if (r?.kind !== 'cd-oneticket') return;
		expect(r.validityStart).toBe('2024-06-01');
		expect(r.validityEnd).toBe('2024-06-02');
	});

	it('reads the stations as ČD numbers, which are UIC codes under 54', () => {
		// a five digit station number and a check digit
		const e = parseSsb(ssb(CD_RICS, 24, oneTicket({ from: 123450, to: 678904 })), REFERENCE);
		const r = e.data;
		expect(r?.kind).toBe('cd-oneticket');
		if (r?.kind !== 'cd-oneticket') return;
		expect(r.departureStation).toEqual({ value: '5412345', type: 'uic' });
		expect(r.arrivalStation).toEqual({ value: '5467890', type: 'uic' });

		const none = parseSsb(ssb(CD_RICS, 24, oneTicket({ from: 0, to: 0 })), REFERENCE);
		if (none.data?.kind !== 'cd-oneticket') return;
		expect(none.data.departureStation).toBeNull();
	});

	it('reads the inspection flags, which say what has to be checked', () => {
		const discount = parseSsb(ssb(CD_RICS, 24, oneTicket({ flags: 0x0080 })), REFERENCE);
		if (discount.data?.kind !== 'cd-oneticket') return;
		expect(discount.data.informationFlags.cd?.checkFareDiscounts).toBe(true);
		expect(discount.data.informationFlags.checkPassengerId).toBe(false);

		const id = parseSsb(ssb(CD_RICS, 24, oneTicket({ flags: 0x0001 | 0x2000 })), REFERENCE);
		if (id.data?.kind !== 'cd-oneticket') return;
		expect(id.data.informationFlags.checkPassengerId).toBe(true);
		expect(id.data.informationFlags.cd?.reservationOnlyTicket).toBe(true);
		expect(id.data.informationFlags.cd?.checkFareDiscounts).toBe(false);
	});

	it('reads the record whoever issued it, not just for ČD', () => {
		// the OneTicket tariff is shared, and other carriers issue the same record
		for (const rics of [CD_RICS, ARRIVA_RICS]) {
			const e = parseSsb(ssb(rics, 24, oneTicket({ sjt: 'AV00231A0AA0A0' })), REFERENCE);
			expect(e.issuerRics, `rics ${rics}`).toBe(rics);
			expect(e.data?.kind, `rics ${rics}`).toBe('cd-oneticket');
			expect(e.unsupported, `rics ${rics}`).toBeUndefined();
		}
	});

	it('keeps the free text, which is where the fare blocks live', () => {
		const e = parseSsb(ssb(CD_RICS, 24, oneTicket({ extra: 'V=2896C=190' })), REFERENCE);
		if (e.data?.kind !== 'cd-oneticket') return;
		expect(e.data.extraText).toBe('V=2896C=190');
	});
});

/** Five characters as one 30 bit ASCII-6 value, as B.12 writes text. */
function ascii6(text: string): number {
	return [...text.padEnd(5, ' ')].reduce((n, c) => n * 64 + c.charCodeAt(0) - 0x20, 0);
}

describe('station codes', () => {
	/** CFL, whose tickets are what turned this up. */
	const CFL_RICS = 82;
	const BENERAIL_RICS = 3018;

	it('reads two 30 bit numbers with the flag set, rather than decoding text', () => {
		const e = parseSsb(
			ssb(CFL_RICS, 2, nonReservation({ from: 8212345, to: 8867890 })),
			REFERENCE
		);
		const r = e.data;
		expect(r?.kind).toBe('non-reservation');
		if (r?.kind !== 'non-reservation') return;

		expect(r.departureStation).toEqual({ value: '8212345', type: 'uic' });
		expect(r.arrivalStation).toEqual({ value: '8867890', type: 'uic' });
	});

	it('drops the high bits, which carry something else', () => {
		const e = parseSsb(
			ssb(CFL_RICS, 2, nonReservation({ from: 8212345, to: 100000000 + 8867890 })),
			REFERENCE
		);
		if (e.data?.kind !== 'non-reservation') return;
		expect(e.data.arrivalStation.value).toBe('8867890');
	});

	it('reads numbers with the flag set for every issuer but Benerail', () => {
		for (const rics of [80, 82, 88, 1080, 1088, CD_RICS]) {
			const e = parseSsb(
				ssb(rics, 2, nonReservation({ from: 5400010, to: 5400020 })),
				REFERENCE
			);
			if (e.data?.kind !== 'non-reservation') continue;
			expect(e.data.departureStation, `rics ${rics}`).toEqual({ value: '5400010', type: 'uic' });
		}
	});

	it('reads Benerail mnemonics as text whatever the flag says', () => {
		for (const stationFlag of [true, false]) {
			const e = parseSsb(
				ssb(
					BENERAIL_RICS,
					2,
					nonReservation({ stationFlag, from: ascii6('BEABC'), to: ascii6('NLXYZ') })
				),
				REFERENCE
			);
			if (e.data?.kind !== 'non-reservation') throw new Error('not a non-reservation ticket');
			expect(e.data.departureStation).toEqual({ value: 'BEABC', type: 'benerail' });
			expect(e.data.arrivalStation).toEqual({ value: 'NLXYZ', type: 'benerail' });
		}
	});

	it('falls back to text with the flag set where the numbers are not UIC codes', () => {
		// as a number the second is not seven digits under a known country
		const e = parseSsb(
			ssb(CFL_RICS, 2, nonReservation({ from: ascii6('AB1'), to: ascii6('XX9') })),
			REFERENCE
		);
		if (e.data?.kind !== 'non-reservation') throw new Error('not a non-reservation ticket');
		expect(e.data.departureStation).toEqual({ value: 'AB1', type: 'other' });
		expect(e.data.arrivalStation).toEqual({ value: 'XX9', type: 'other' });
	});

	it('shows the raw numbers where neither reading holds', () => {
		// country 11 is not one, and 63 is not a character a code uses
		const junk = 63 * 64 ** 4 + 1;
		const e = parseSsb(
			ssb(CFL_RICS, 2, nonReservation({ from: 1112345, to: junk })),
			REFERENCE
		);
		if (e.data?.kind !== 'non-reservation') throw new Error('not a non-reservation ticket');
		expect(e.data.departureStation).toEqual({ value: '1112345', type: 'other' });
		expect(e.data.arrivalStation).toEqual({ value: String(junk), type: 'other' });
	});

	it('reads the same 30 bits for ČD with the flag clear and no code list', () => {
		// ČD writes it this way too: list type 0 in the top four bits
		const e = parseSsb(
			ssb(CD_RICS, 2, nonReservation({ stationFlag: false, from: 5400010, to: 5400020 })),
			REFERENCE
		);
		if (e.data?.kind !== 'non-reservation') return;
		expect(e.data.departureStation).toEqual({ value: '5400010', type: 'uic' });
		expect(e.data.arrivalStation).toEqual({ value: '5400020', type: 'uic' });
	});

	it('reads a list of 0 as a code list for anyone but ČD', () => {
		const e = parseSsb(
			ssb(CFL_RICS, 2, nonReservation({ stationFlag: false, from: 5400010, to: 5400020 })),
			REFERENCE
		);
		if (e.data?.kind !== 'non-reservation') throw new Error('not a non-reservation ticket');
		// the list's four bits are not part of the code, and list 0 is not UIC
		expect(e.data.departureStation.type).toBe('other');
		expect(e.data.departureStation.value).not.toBe('5400010');
	});

	it('reads a code list and two 28 bit codes where the list is set', () => {
		// list 1 is UIC: four bits of list, then two 28 bit codes across the
		// two 30 bit fields the helper writes
		const [a, b] = [87000018, 87000026];
		const from = (1 << 26) | (a >>> 2);
		const to = (a & 3) * 2 ** 28 + b;
		const e = parseSsb(
			ssb(1187, 2, nonReservation({ stationFlag: false, from, to })),
			REFERENCE
		);
		if (e.data?.kind !== 'non-reservation') return;
		expect(e.data.departureStation).toEqual({ value: String(a), type: 'uic' });
		expect(e.data.arrivalStation).toEqual({ value: String(b), type: 'uic' });
	});
});

describe('SNCF non-reservation tickets', () => {
	it('reads the binary fields where other issuers have text', () => {
		const e = parseSsb(
			ssb(SNCF_RICS, 2, nonReservation({ open: sncfOpen({ zones: [1, 3, 64] }) })),
			REFERENCE
		);
		const r = e.data;
		expect(r?.kind).toBe('non-reservation');
		if (r?.kind !== 'non-reservation') return;
		expect(r.extraText).toBe('');
		expect(r.cd).toBeNull();
		expect(r.sncf).toEqual({
			networkId: 250001,
			contractProvider: 2,
			tariffCode: 'AB12',
			via: 0,
			zones: [1, 3, 64],
			price: 1234,
			paymentMethod: 0,
			retailChannel: '01',
			distanceKm: 42,
			terminalId: '7',
			routeConstraint: true
		});
	});

	it('leaves other issuers to their open text', () => {
		const e = parseSsb(ssb(82, 2, nonReservation({ extra: 'FREE TEXT' })), REFERENCE);
		if (e.data?.kind !== 'non-reservation') return;
		expect(e.data.sncf).toBeNull();
		expect(e.data.extraText).toBe('FREE TEXT');
	});
});

describe('ČD non-reservation tickets', () => {
	it('reads the price, distance and UPOK blocks, with or without "="', () => {
		for (const extra of ['V=123,C=4500,D=17', 'V123,C4500,D17']) {
			const e = parseSsb(ssb(CD_RICS, 2, nonReservation({ extra })), REFERENCE);
			const r = e.data;
			expect(r?.kind).toBe('non-reservation');
			if (r?.kind !== 'non-reservation') return;
			expect(r.cd, extra).toEqual({ price: 4500, distanceKm: 17, upok: '123', unidentified: [] });
			expect(r.extraText).toBe('');
		}
	});

	it('lists the blocks it does not read', () => {
		const e = parseSsb(ssb(CD_RICS, 2, nonReservation({ extra: 'V1,C100,T0,K2,Q9' })), REFERENCE);
		if (e.data?.kind !== 'non-reservation') return;
		const u = e.data.cd!.unidentified;
		expect(u.map((f) => [f.unit, f.start, f.raw])).toEqual([
			['field', 2, 'T0'],
			['field', 3, 'K2'],
			['field', 4, 'Q9']
		]);
		expect(u[2].hint).toMatch(/not known/);
	});
});

describe('pass countries', () => {
	it('names the zone codes above 99 and countries below', () => {
		expect(passCountryName(101)).toMatch(/Benelux/);
		expect(passCountryName(100)).toMatch(/All countries/);
		expect(passCountryName(108)).toMatch(/Minoan/);
		expect(passCountryName(150)).toBe('zone 150');
		expect(passCountryName(80)).not.toMatch(/zone/);
	});
});

/** Pass body, ticket type 4, up to the countries; the rest stays zero. */
function pass({ subType = 1, startOffset = 0, endOffset = 30, countries = [100] } = {}) {
	return (w: BitWriter) => {
		w.int(1, 7).int(0, 7).bool(false).int(2, 6);
		w.str6('PASS0001', 14); // bits 21..105
		w.int(4, 4).int(100, 9); // year digit, issuing day
		w.int(subType, 2); // bits 118..120
		w.int(startOffset, 9).int(endOffset, 9); // bits 120..138
		w.int(15, 7); // travel days
		for (let i = 0; i < 5; i++) w.int(countries[i] ?? 0, 7); // bits 145..180
	};
}

describe('information message and sub-types', () => {
	it('reads the information message as flags on every record', () => {
		const e = parseSsb(ssb(82, 2, nonReservation({ informationMessage: 3 })), REFERENCE);
		if (e.data?.kind !== 'non-reservation') throw new Error('not a non-reservation ticket');
		expect(e.data.informationMessage).toBe(3);
		expect(e.data.informationFlags.checkPassengerId).toBe(true);
		expect(e.data.informationFlags.checkPassengerRailPass).toBe(true);
		expect(e.data.informationFlags.otherBits).toBe(0);
	});

	it("names ČD's bits only on ČD's tickets, and leaves the rest as bits", () => {
		const other = parseSsb(ssb(82, 2, nonReservation({ informationMessage: 0x0081 })), REFERENCE);
		if (other.data?.kind !== 'non-reservation') throw new Error('not a non-reservation ticket');
		expect(other.data.informationFlags.checkPassengerId).toBe(true);
		expect(other.data.informationFlags.cd).toBeNull();
		expect(other.data.informationFlags.otherBits).toBe(0x0080);

		const cd = parseSsb(ssb(CD_RICS, 2, nonReservation({ informationMessage: 0x0085 })), REFERENCE);
		if (cd.data?.kind !== 'non-reservation') throw new Error('not a non-reservation ticket');
		expect(cd.data.informationFlags.cd?.checkFareDiscounts).toBe(true);
		expect(cd.data.informationFlags.otherBits).toBe(0x0004);
	});

	it('reads the pass sub-type, and an open date as no date', () => {
		const open = parseSsb(ssb(1080, 4, pass({ subType: 2, startOffset: 0 })), REFERENCE);
		if (open.data?.kind !== 'pass') throw new Error('not a pass');
		expect(open.data.subType).toBe(2);
		expect(open.data.validityStart).toBeNull();
		expect(open.data.countries).toEqual([100]);

		const dated = parseSsb(ssb(1080, 4, pass({ startOffset: 1 })), REFERENCE);
		if (dated.data?.kind !== 'pass') throw new Error('not a pass');
		expect(dated.data.validityStart).toBe('2024-04-10');
	});
});

describe('ZSSK domestic record (SSB version 15)', () => {
	const ZSSK_RICS = 1156;

	/** Version 15 header, then a body and seal slot of invented bits. */
	function zssk(issuerRics = ZSSK_RICS): Uint8Array {
		const w = new BitWriter();
		w.int(15, 4).int(issuerRics, 14).int(14, 4).int(18, 5);
		w.int(1, 5).int(100, 9); // something in the body to show
		return w.padTo(58 * 8).bytes(114);
	}

	it('reads the header and lists the body, through the dispatcher', () => {
		const c = parsePayload(zssk());
		expect(c.kind).toBe('ssb');
		if (c.kind !== 'ssb') return;
		const e = c.envelope;
		expect([e.version, e.issuerRics, e.keyId, e.ticketType]).toEqual([15, ZSSK_RICS, 14, 18]);
		expect(e.data).toBeNull();
		expect(e.unsupported).toMatch(/ZSSK/);
		expect(e.unidentified!.find((f) => f.start === 5)!.value).toBe(100);
	});

	it('lists every body bit exactly once', () => {
		const e = parseSsb(zssk(), REFERENCE);
		const seen = new Array(58 * 8 - 27).fill(0);
		for (const f of e.unidentified!) for (let i = f.start; i < f.end; i++) seen[i]++;
		expect(seen.every((n) => n === 1)).toBe(true);
	});

	it('takes version 15 from ZSSK only', () => {
		expect(isSsb(zssk())).toBe(true);
		expect(isSsb(zssk(1154))).toBe(false);
		expect(parsePayload(zssk(1154)).kind).not.toBe('ssb');
	});
});
