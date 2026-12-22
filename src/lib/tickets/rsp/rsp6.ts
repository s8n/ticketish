// SPDX-FileCopyrightText: 2026 ave
// SPDX-License-Identifier: EUPL-1.2
// Ported from zuegli (EUPL-1.2), so it cannot also be offered under MIT.

/**
 * UK RSP6 barcodes ("06" tickets / "08" railcards).
 *
 * The barcode is ASCII: type + ticket reference + issuer, followed by a
 * base26-encoded RSA signature with message recovery: raising it to the
 * issuer's public exponent recovers the padded payload, whose last 8 bytes
 * are a SHA-256 integrity check. Public keys are published by RSP; the copy
 * here is vendored from eta's rsp6-decoder (MIT).
 *
 * Bit layouts ported from zuegli's main/rsp/data.py, and the UTN decoding
 * from its main/rsp/utn.py (both EUPL-1.2).
 */
import keysJson from './keys.json' with { type: 'json' };
import { sha256 } from './sha256.ts';
import { Bits } from '../bits.ts';
import { bigIntToBytes, bytesToBigInt, modPow } from '../bigint.ts';
import { hex, isPrintableAscii } from '../bytes.ts';
import { isoDate, plusDays, timeOfDay } from '../dates.ts';
import { unidentifiedBits, type Range, type UnidentifiedField } from '../unidentified.ts';

export interface RspKey {
	issuer_id: string;
	modulus_hex: string;
	public_exponent_hex: string;
}

/** Key store, overridable so tests can sign with their own throwaway key. */
export type RspKeyStore = Record<string, RspKey[]>;

const KEYS = keysJson as unknown as RspKeyStore;

export interface Rsp6Reservation {
	/** The retail service id, two letters and four digits: "XX0200". */
	serviceId: string;
	coach: string;
	seat: string;
}

export interface Rsp6PurchaseData {
	purchaseDate: string;
	pricePence: number;
	purchaseReference: string;
	/**
	 * The field as it stands. The two references disagree on what it means:
	 * zuegli reads it as the days less one, so 0 is one day and 1 is two,
	 * while rsp6-decoder reads it as the days themselves and maps only 0 to
	 * one day. Where it is not 0 the ticket may be valid a day longer than
	 * the number says, and nothing here settles which.
	 */
	daysOfValidity: number;
}

export interface Rsp6TicketData {
	kind: 'ticket';
	mandatoryManualCheck: boolean;
	nonRevenue: boolean;
	specVersion: number;
	ticketReference: string;
	/** A check character over the ticket. */
	checksum: string;
	barcodeVersion: number;
	standardClass: boolean;
	lennonTicketType: string;
	fareLabel: string;
	originNlc: string;
	destinationNlc: string;
	sellingNlc: string;
	childTicket: boolean;
	couponType: 'single' | 'season' | 'outbound' | 'inbound';
	discountCode: number;
	routeCode: number;
	startDate: string; // YYYY-MM-DDTHH:MM local (Europe/London)
	departTimeFlag: 'notSet' | 'validAfter' | 'specificDeparture' | 'suggestedDeparture';
	passengerId: number;
	/** The passenger id as rsp6-decoder writes it, "PPT1234", or null where it has none. */
	passengerIdCode: string | null;
	/**
	 * Bits 255 to 327, which zuegli reads as the reference of a parent ticket
	 * and rsp6-decoder as the passenger's name.
	 */
	parentTicketReference: string;
	/** Bits 327 to 329, whose values neither reference maps. */
	passengerGender: number;
	restrictionCode: string;
	bidirectional: boolean;
	carnetCount: number;
	limitedDurationCode: number;
	/** How long the ticket lasts from its start, where the code is one of the table's. */
	limitedDurationMinutes: number | null;
	/** Bit 385, which says free text follows the reservations. */
	printFreeUse: boolean;
	purchase: Rsp6PurchaseData | null;
	reservations: Rsp6Reservation[];
	/** Free text, empty unless bit 385 says there is some. */
	freeUse: string;
	/** The ranges no field reads, among them those the references disagree on. */
	unidentified: UnidentifiedField[];
}

export interface Rsp6RailcardData {
	kind: 'railcard';
	mandatoryManualCheck: boolean;
	nonRevenue: boolean;
	specVersion: number;
	issuerId: string;
	ticketReference: string;
	checksum: string;
	barcodeVersion: number;
	startDate: string;
	endDate: string;
	passenger1: string;
	passenger2: string | null;
	purchaseDate: string;
	railcardType: string;
	railcardTypeName: string;
	railcardNumber: string;
	sellingMachineType: number;
	sellingNlc: string;
	sellingMachineNumber: number;
	sellingTransactionNumber: number;
	/** zuegli's no_ipe, a flag it names and does not explain. */
	noIpe: boolean;
	freeUse: string;
	/** The bits zuegli has as reserved, and anything past the free text. */
	unidentified: UnidentifiedField[];
}

/**
 * The ticket reference read as a UTN, the unique ticket number: a base 30
 * number packing the day of issue, the issuing machine and its transaction.
 */
export interface Rsp6Utn {
	transaction: number;
	machine: number;
	/** Days from the start of the cycle of issue, which rolls over (see `utn`). */
	dayOfIssue: number;
	/** The day of issue as a date, where the ticket's own dates pin the cycle. */
	issueDate: string | null;
}

export interface Rsp6Ticket {
	ticketType: '06' | '08';
	ticketRef: string;
	issuerId: string;
	/** The ticket reference as a UTN, null when it is not one. */
	utn: Rsp6Utn | null;
	keyRecovered: boolean;
	error?: string;
	data: Rsp6TicketData | Rsp6RailcardData | null;
	payloadHex?: string;
	/** Data blocks an issuer added after the signature, which it does not cover. */
	additionalHex?: string;
}

export function isRsp6(data: Uint8Array): boolean {
	if (data.length < 20) return false;
	const s = asciiOrNull(data);
	if (!s) return false;
	if (!s.startsWith('06') && !s.startsWith('08')) return false;
	return /^[A-Z0-9]{15}[A-Z]+$/.test(s);
}

function asciiOrNull(data: Uint8Array): string | null {
	return isPrintableAscii(data) ? new TextDecoder().decode(data) : null;
}

/**
 * eta-style base26: digits read back to front, giving the signature's bytes
 * last to first. A signature that ends in zero bytes leaves the number short
 * by them, since they lead it, so the bytes are laid out at the key's width
 * before they are turned round. Null for a number too wide for the key.
 */
function base26ToBigInt(s: string): bigint {
	let num = 0n;
	for (let i = s.length - 1; i >= 0; i--) {
		num = num * 26n + BigInt(s.charCodeAt(i) - 65);
	}
	return num;
}

/** The signed message, and what follows the signature in the barcode. */
interface Recovered {
	payload: Uint8Array;
	additional: Uint8Array;
}

/** Recover the signed message; returns null if padding or hash don't check out. */
function recoverPayload(b26: string, issuerId: string, keys_: RspKeyStore): Recovered | null {
	const keys = keys_[issuerId];
	if (!keys) return null;
	const all = base26ToBigInt(b26);
	for (const key of keys) {
		const modulus = BigInt('0x' + key.modulus_hex);
		// a signature that ends in zero bytes is a shorter number, so the bytes
		// are laid out at the key's width before they are turned round
		const width = bigIntToBytes(modulus).length;
		const num = bytesToBigInt(bigIntToBytes(BigInt.asUintN(width * 8, all), width).reverse());
		const recovered = modPow(num, BigInt('0x' + key.public_exponent_hex), modulus);
		const rb = bigIntToBytes(recovered);
		let data: Uint8Array;
		if (rb[0] === 1) {
			let off = 1;
			while (off < rb.length && rb[off] === 0xff) off++;
			if (rb[off] !== 0) continue;
			data = rb.subarray(off + 1);
		} else if (rb[0] === 2) {
			let off = 1;
			while (off < rb.length && rb[off] !== 0) off++;
			data = rb.subarray(off + 1);
		} else {
			continue;
		}
		const body = data.subarray(0, data.length - 8);
		const hash = data.subarray(data.length - 8);
		const digest = sha256(body).subarray(0, 8);
		if (digest.every((x, i) => x === hash[i])) {
			const rest = all >> BigInt(width * 8);
			return { payload: body, additional: rest ? bigIntToBytes(rest).reverse() : new Uint8Array() };
		}
	}
	return null;
}

/** RSP6 dates count days from this one. */
const RSP_EPOCH = new Date(Date.UTC(1997, 0, 1));

/** Bit-addressed reads over the recovered payload, plus RSP6's own encodings. */
class RspBits extends Bits {
	date(start: number, end: number): string {
		return isoDate(plusDays(RSP_EPOCH, this.int(start, end)));
	}
	time(start: number, end: number): string {
		return timeOfDay(this.int(start, end));
	}
}

const COUPON_TYPES = ['single', 'season', 'outbound', 'inbound'] as const;

/** The coupon type in words, for the view and the pass alike. */
export const COUPON_LABELS: Record<Rsp6TicketData['couponType'], string> = {
	single: 'Single',
	season: 'Season',
	outbound: 'Return, outbound',
	inbound: 'Return, inbound'
};
const DEPART_FLAGS = ['notSet', 'validAfter', 'specificDeparture', 'suggestedDeparture'] as const;

/**
 * Limited duration codes, the same in zuegli and rsp6-decoder, as minutes
 * from the start of validity. Code 0 and 15 are no limit.
 */
const LIMITED_DURATION_MINUTES: Record<number, number> = {
	1: 15,
	2: 30,
	3: 45,
	4: 60,
	5: 90,
	6: 120,
	7: 180,
	8: 240,
	9: 300,
	10: 360,
	11: 480,
	12: 600,
	13: 720,
	14: 1080
};

/**
 * The passenger id's prefixes, by the id's ten thousands, from rsp6-decoder's
 * decode_passenger_id (MIT). The last four digits are the rest of the id.
 */
const PASSENGER_ID_PREFIXES = ['', 'CCD', 'DCD', 'PPT', 'DLC', 'AFC', 'NIC', 'NHS'];

/** The id as a prefix and four digits, or null for 0 or a prefix outside the list. */
export function passengerIdCode(id: number): string | null {
	const prefix = PASSENGER_ID_PREFIXES[Math.floor(id / 10000)];
	if (!prefix) return null;
	return `${prefix}${String(id % 10000).padStart(4, '0')}`;
}

/**
 * Where zuegli and rsp6-decoder read the same bits two different ways, and
 * the tickets seen do not settle it, the bits are listed rather than read.
 */
export const UNIDENTIFIED: readonly Range[] = [
	[
		1,
		5,
		'zuegli reads bit 1 as multiple supplements apply, bit 2 as on paper and bits 3 to 4 as ' +
			'a static or dynamic indicator; rsp6-decoder has bits 1 to 7 as one unknown field with ' +
			'many different values. Clear on the tickets seen.'
	],
	[
		347,
		372,
		'zuegli reads bit 347 as via London and bits 348 to 371 as an OSI NLC; rsp6-decoder ' +
			'reads bits 347 to 370 as four characters LNER tickets carry and bit 371 as an ' +
			'unknown flag, usually clear. Clear on the tickets seen.'
	],
	[
		383,
		384,
		'zuegli reads it as there being no sub UTN; rsp6-decoder as the free text being ' +
			'extended to bit 863, which is how the free text is read here. Set on the tickets seen.'
	]
];

/** The disputed ranges inside the purchase details, present only with them. */
const PURCHASE_UNIDENTIFIED: readonly Range[] = [
	[
		436,
		449,
		'zuegli reads bit 436 as discounted and bits 437 to 448 as a two character ' +
			'restriction; rsp6-decoder skips them. The tickets seen have bit 436 clear and two ' +
			'digits after it, which do not read as a restriction code.'
	],
	[
		506,
		512,
		'zuegli reads bits 506 to 508 as additional adults and 509 to 511 as additional ' +
			'children; rsp6-decoder has them as always zero. Clear on the tickets seen.'
	]
];

/** The railcard's reserved bits, as zuegli has them. */
const RAILCARD_UNIDENTIFIED: readonly Range[] = [
	[541, 566, 'Reserved for future use in zuegli.'],
	[743, 744, 'Reserved for future use in zuegli.']
];

const RAILCARD_NAMES: Record<string, string> = {
	TSU: '16-17 Saver',
	YNG: '16-25 Railcard',
	TST: '26-30 Railcard',
	SRN: 'Senior Railcard',
	FAM: 'Family & Friends Railcard',
	DIS: 'Disabled Persons Railcard',
	HMF: 'HM Forces Railcard',
	VET: 'Veterans Railcard',
	NEW: 'Network Railcard',
	NGC: 'Gold Card',
	'2TR': 'Two Together Railcard',
	CRC: 'Cambrian Railcard',
	CTD: 'Cotswold Railcard',
	DRD: 'Dales Railcard',
	DCR: 'Devon & Cornwall Railcard',
	EVC: 'Esk Valley Railcard',
	HOW: 'Heart of Wales Railcard',
	HRC: 'Highlands Railcard',
	IRC: 'Island Resident Card',
	PBR: 'Pembrokeshire Railcard',
	JCP: 'Jobcentre Plus Travel Discount Card',
	PRV: 'Staff Travel Card'
};

function parseTicketData(payload: Uint8Array): Rsp6TicketData {
	if (payload.length < 108) throw new Error(`RSP6 payload too short (${payload.length} bytes)`);
	const d = new RspBits(payload);
	const hasOptional = d.bool(384);
	const numReservations = d.int(386, 390);

	let offset = 390;
	let purchase: Rsp6PurchaseData | null = null;
	if (hasOptional) {
		purchase = {
			purchaseDate: `${d.date(offset, offset + 14)}T${d.time(offset + 14, offset + 25)}`,
			pricePence: d.int(offset + 25, offset + 46),
			// 436 to 449 are in PURCHASE_UNIDENTIFIED
			purchaseReference: d.str(offset + 59, offset + 107),
			daysOfValidity: d.int(offset + 107, offset + 116)
			// and so are 506 to 512
		};
		offset += 122;
	}

	const reservations: Rsp6Reservation[] = [];
	for (let i = 0; i < numReservations; i++) {
		const seatLetters = d.str(offset + 32, offset + 38);
		const seatNum = d.int(offset + 38, offset + 45);
		// the number is zero padded to four digits, the way the id is printed
		const serviceNumber = String(d.int(offset + 12, offset + 26)).padStart(4, '0');
		reservations.push({
			serviceId: `${d.str(offset, offset + 12)}${serviceNumber}`,
			coach: d.str(offset + 26, offset + 32),
			seat: seatNum ? `${seatNum}${seatLetters}` : ''
		});
		offset += 45;
		// room for four beside the purchase details, which end exactly on 692
		if (offset + 45 > 692) break;
	}

	const free = freeText(d, payload.length * 8, offset);
	const ranges: Range[] = [...UNIDENTIFIED, ...(purchase ? PURCHASE_UNIDENTIFIED : [])];
	if (free.end < payload.length * 8) {
		ranges.push([
			free.end,
			payload.length * 8,
			'After the free text, or the reservations where there is none, to the end of the ' +
				'payload. rsp6-decoder has the bits from 863 as unknown. Clear on the tickets seen.'
		]);
	}
	const limitedDurationCode = d.int(379, 383);

	return {
		kind: 'ticket',
		mandatoryManualCheck: d.bool(0),
		nonRevenue: d.bool(5),
		specVersion: d.int(6, 8),
		ticketReference: d.str(8, 62),
		checksum: d.str(62, 68),
		barcodeVersion: d.int(68, 72),
		standardClass: d.bool(72),
		lennonTicketType: d.str(73, 91),
		fareLabel: d.str(91, 109),
		originNlc: d.str(109, 133).replace(/^[ 0]+/, ''),
		destinationNlc: d.str(133, 157).replace(/^[ 0]+/, ''),
		sellingNlc: d.str(157, 181).replace(/^[ 0]+/, ''),
		childTicket: d.bool(181),
		couponType: COUPON_TYPES[d.int(182, 184)],
		discountCode: d.int(184, 194),
		routeCode: d.int(194, 211),
		startDate: `${d.date(211, 225)}T${d.time(225, 236)}`,
		departTimeFlag: DEPART_FLAGS[d.int(236, 238)],
		passengerId: d.int(238, 255),
		passengerIdCode: passengerIdCode(d.int(238, 255)),
		parentTicketReference: d.str(255, 327),
		passengerGender: d.int(327, 329),
		restrictionCode: d.str(329, 347),
		bidirectional: d.bool(372),
		carnetCount: d.int(373, 379),
		limitedDurationCode,
		limitedDurationMinutes: LIMITED_DURATION_MINUTES[limitedDurationCode] ?? null,
		printFreeUse: d.bool(385),
		purchase,
		reservations,
		freeUse: free.text,
		unidentified: unidentifiedBits(d, ranges)
	};
}

/**
 * The free text after the reservations, rsp6-decoder's reading: present only
 * when bit 385 is set, running to bit 783, or 863 when bit 383 is set, in
 * whole six bit characters. A payload is at least 864 bits, so the limit is
 * inside it, and the clamp keeps it there should that ever change.
 */
function freeText(d: RspBits, payloadBits: number, start: number): { text: string; end: number } {
	if (!d.bool(385)) return { text: '', end: start };
	const limit = Math.min(d.bool(383) ? 863 : 783, payloadBits);
	const end = start + Math.max(0, Math.floor((limit - start) / 6)) * 6;
	return { text: d.str(start, end), end };
}

function parseRailcardData(payload: Uint8Array): Rsp6RailcardData {
	if (payload.length < 108) throw new Error(`RSP6 payload too short (${payload.length} bytes)`);
	const d = new RspBits(payload);
	const fullName = (title: string, forename: string, surname: string) =>
		[title, forename, surname].filter(Boolean).join(' ').trim();
	const p1 = fullName(d.str(108, 132), d.str(132, 222), d.str(222, 312));
	const p2 = fullName(d.str(312, 336), d.str(336, 426), d.str(426, 516));
	const railcardType = d.str(566, 584);
	const ranges: Range[] = [...RAILCARD_UNIDENTIFIED];
	if (payload.length * 8 > 864) {
		ranges.push([864, payload.length * 8, 'After the free text, to the end of the payload.']);
	}
	return {
		kind: 'railcard',
		mandatoryManualCheck: d.bool(0),
		nonRevenue: d.bool(1),
		specVersion: d.int(2, 4),
		issuerId: d.str(4, 16),
		ticketReference: d.str(16, 70),
		checksum: d.str(70, 76),
		barcodeVersion: d.int(76, 80),
		startDate: d.date(80, 94),
		endDate: d.date(94, 108),
		passenger1: p1,
		passenger2: p2 || null,
		purchaseDate: `${d.date(516, 530)}T${d.time(530, 541)}`,
		railcardType,
		railcardTypeName: RAILCARD_NAMES[railcardType] ?? railcardType,
		railcardNumber: d.str(584, 680),
		sellingMachineType: d.int(680, 687),
		sellingNlc: d.str(687, 711).replace(/^[ 0]+/, ''),
		sellingMachineNumber: d.int(711, 725),
		sellingTransactionNumber: d.int(725, 742),
		noIpe: d.bool(742),
		freeUse: d.str(744, 864),
		unidentified: unidentifiedBits(d, ranges)
	};
}

/** The UTN alphabet: base 30, without vowels, 0 or 1. */
const UTN_ALPHABET = 'BCDEFGHJKLMNPQRSTVWXYZ23456789';

/** The day count's cycle starts, one every five years from this one. */
const UTN_EPOCH_YEAR = 2015;

/**
 * Issuers zuegli treats as also counting the day in plain 2048 day cycles
 * from the epoch, the field's own width, rather than five year ones.
 */
const UTN_2048_ISSUERS = new Set(['TP', 'TV', 'TK', 'TS']);

/**
 * The furthest the day of issue is taken to lie from the date it is pinned
 * to. A ticket's purchase date is its day of issue on the tickets seen, and
 * a start date is rarely far past it; beyond this the reference is not read
 * as a date at all.
 */
const UTN_MAX_DRIFT_DAYS = 366;

/**
 * The ticket reference as a UTN.
 *
 * The day of issue is eleven bits counted from 31 December 2015, and the
 * count starts again every five years, from 31 December 2020, 2025 and so
 * on. Which cycle a ticket belongs to is not in the barcode. zuegli takes
 * the latest one not after today, which goes wrong once a ticket is older
 * than a cycle; here the cycle is the one that puts the day nearest the
 * ticket's own purchase date, or its start date where there are no purchase
 * details. Without either, because the payload could not be recovered, or
 * when no cycle lands within a year of it, the date is left out and only the
 * count is kept.
 *
 * The issuers in `UTN_2048_ISSUERS` keep an ambiguity this cannot settle.
 * Their second 2048 day cycle starts 221 days after the 2020 five year one,
 * so on those tickets the same count gives two dates 221 days apart, and
 * further apart in later cycles. A purchase date is the day of issue, so it
 * picks the right one. A start date only bounds the day of issue from above:
 * a ticket bought more than about 110 days before it starts lands nearer the
 * later candidate, and the date shown can be the wrong one of the two.
 */
export function utn(ref: string, issuerId: string, anchor: string | null): Rsp6Utn | null {
	let n = 0n;
	for (const c of ref) {
		const digit = UTN_ALPHABET.indexOf(c);
		if (digit < 0) return null;
		n = n * 30n + BigInt(digit);
	}
	const dayOfIssue = Number((n >> 31n) & 0x7ffn);
	return {
		transaction: Number(n & 0x1ffffn),
		machine: Number((n >> 17n) & 0x3fffn),
		dayOfIssue,
		issueDate: anchor ? utnIssueDate(dayOfIssue, issuerId, anchor) : null
	};
}

function utnIssueDate(day: number, issuerId: string, anchor: string): string | null {
	const DAY = 86_400_000;
	const target = Date.parse(`${anchor.slice(0, 10)}T00:00Z`);
	if (Number.isNaN(target)) return null;
	// every cycle that could put the day within reach of the anchor
	const until = target + UTN_MAX_DRIFT_DAYS * DAY;
	const first = new Date(Date.UTC(UTN_EPOCH_YEAR, 11, 31));
	const candidates: Date[] = [];
	for (let year = UTN_EPOCH_YEAR; Date.UTC(year, 11, 31) <= until; year += 5) {
		candidates.push(plusDays(new Date(Date.UTC(year, 11, 31)), day));
	}
	if (UTN_2048_ISSUERS.has(issuerId)) {
		for (let start = first; start.getTime() <= until; start = plusDays(start, 2048)) {
			candidates.push(plusDays(start, day));
		}
	}
	const distance = (d: Date) => Math.abs(d.getTime() - target);
	const best = candidates.reduce<Date | null>(
		(a, c) => (a === null || distance(c) < distance(a) ? c : a),
		null
	);
	if (!best || distance(best) > UTN_MAX_DRIFT_DAYS * DAY) return null;
	return isoDate(best);
}

export function parseRsp6(data: Uint8Array, keys: RspKeyStore = KEYS): Rsp6Ticket {
	const s = asciiOrNull(data);
	if (!s || !isRsp6(data)) throw new Error('not an RSP6 barcode');
	const ticketType = s.slice(0, 2) as '06' | '08';
	const base = {
		ticketType,
		ticketRef: s.slice(2, 11),
		issuerId: s.slice(13, 15)
	};

	const recovered = recoverPayload(s.slice(15), base.issuerId, keys);
	if (!recovered) {
		return {
			...base,
			utn: utn(base.ticketRef, base.issuerId, null),
			keyRecovered: false,
			error: keys[base.issuerId]
				? 'signature recovery failed with all known keys for this issuer'
				: `no published key for issuer ${base.issuerId}`,
			data: null
		};
	}

	const { payload, additional } = recovered;
	const additionalHex = additional.length ? hex(additional) : undefined;
	try {
		const parsed = ticketType === '08' ? parseRailcardData(payload) : parseTicketData(payload);
		// the purchase is the day of issue; a start date is close after it
		const anchor =
			parsed.kind === 'railcard'
				? parsed.purchaseDate
				: (parsed.purchase?.purchaseDate ?? parsed.startDate);
		return {
			...base,
			utn: utn(base.ticketRef, base.issuerId, anchor),
			keyRecovered: true,
			data: parsed,
			payloadHex: hex(payload),
			additionalHex
		};
	} catch (e) {
		return {
			...base,
			utn: utn(base.ticketRef, base.issuerId, null),
			keyRecovered: true,
			error: e instanceof Error ? e.message : String(e),
			data: null,
			payloadHex: hex(payload),
			additionalHex
		};
	}
}
