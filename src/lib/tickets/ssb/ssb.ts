// SPDX-FileCopyrightText: 2026 ave
// SPDX-License-Identifier: EUPL-1.2
// Ported from zuegli (EUPL-1.2), so it cannot also be offered under MIT.

/**
 * SSB barcodes (the older bit-packed UIC format still used for e.g. NS
 * Keycards). 114+ bytes: a bit-packed header and body, with the trailing 56
 * bytes carrying the signature.
 *
 * Layouts ported from zuegli's main/ssb (EUPL-1.2).
 */
import { Bits } from '../bits.ts';
import { hex } from '../bytes.ts';
import { isUicCountry, uicCountryName } from '../countries.ts';
import { dayOfYearUtc, isoDate, lastDigitYear, plusDays, timeOfDay } from '../dates.ts';
import { unidentifiedBits, unidentifiedFields, type Range, type UnidentifiedField } from '../unidentified.ts';

export interface SsbEnvelope {
	version: number;
	issuerRics: number;
	keyId: number;
	ticketType: number;
	ticketTypeName: string;
	data: SsbRecord | null;
	/** Set when the ticket type has no dedicated parser yet. */
	unsupported?: string;
	/**
	 * The body of a record whose layout is not known, listed in ranges with
	 * what the tickets seen had there. Only ZSSK's domestic record has one.
	 */
	unidentified?: UnidentifiedField[];
	bodyHex: string;
}

export type SsbRecord =
	| SsbKeycard
	| SsbNonReservationTicket
	| SsbReservationTicket
	| SsbGroupTicket
	| SsbPass
	| SsbCdOneTicket;

/** A station reference, as a code in one of the numbering schemes. */
export interface SsbStation {
	value: string;
	/** uic = UIC station code, other = issuer-specific code, benerail = Benerail mnemonic */
	type: 'uic' | 'other' | 'benerail';
}

interface SsbCommon {
	specimen: boolean;
	numAdults: number;
	numChildren: number;
	travelClass: number;
	pnr: string;
	issuingDate: string;
	extraText: string;
	/** What the issuer asks an inspector to check; see SsbInformationFlags. */
	informationMessage: number;
	informationFlags: SsbInformationFlags;
}

export interface SsbNonReservationTicket extends SsbCommon {
	kind: 'non-reservation';
	returnIncluded: boolean;
	validityStart: string;
	validityEnd: string;
	departureStation: SsbStation;
	arrivalStation: SsbStation;
	/** SNCF's binary fields, in place of the open text. */
	sncf: SsbSncfData | null;
	/** ČD's key and value blocks, read out of the open text. */
	cd: SsbCdData | null;
}

/**
 * What SNCF (1187) writes where the record has its open text: binary fields
 * rather than characters, laid out as zuegli reads them and checked against a
 * printed ticket face.
 */
export interface SsbSncfData {
	/** The Calypso network, whose first three digits are the country. */
	networkId: number;
	/** 2 is SNCF. */
	contractProvider: number;
	tariffCode: string;
	/** Zero where there is none. */
	via: number;
	/** Zone numbers, from 1. */
	zones: number[];
	/** In euro cents. */
	price: number;
	paymentMethod: number;
	/** Two characters; see SNCF_RETAIL_CHANNELS. */
	retailChannel: string;
	distanceKm: number;
	terminalId: string;
	routeConstraint: boolean;
}

/**
 * ČD's open text on a non-reservation ticket: comma separated blocks, each a
 * key letter and a number, with or without an "=" between them.
 */
export interface SsbCdData {
	/** C, in haléř. */
	price: number | null;
	/** D. */
	distanceKm: number | null;
	/** V, the UPOK number the face prints. */
	upok: string | null;
	/** Blocks whose key is not read, by their position among the blocks. */
	unidentified: UnidentifiedField[];
}

export interface SsbReservationTicket extends SsbCommon {
	kind: 'reservation';
	/** 0 reservation, 1 integrated reservation ticket, 2 boarding pass; see RESERVATION_SUBTYPES. */
	subType: number;
	departure: string;
	departureStation: SsbStation;
	arrivalStation: SsbStation;
	trainNumber: string;
	coachNumber: number;
	seatNumber: string;
	overbooked: boolean;
}

export interface SsbGroupTicket extends SsbCommon {
	kind: 'group';
	returnIncluded: boolean;
	validityStart: string;
	validityEnd: string;
	departureStation: SsbStation;
	arrivalStation: SsbStation;
	groupLeader: string;
	countermark: number;
}

export interface SsbPass extends SsbCommon {
	kind: 'pass';
	/** See PASS_SUBTYPES. */
	subType: number;
	/** Null for an open dated pass that is still to be activated. */
	validityStart: string | null;
	validityEnd: string;
	travelDays: number;
	countries: number[];
	twoPages: boolean;
}

/**
 * The information message as flags, saying what an inspector has to check.
 * B.12 defines 1, check the passport, and 2, check the railway card, and
 * leaves the rest to the issuer.
 */
export interface SsbInformationFlags {
	checkPassengerId: boolean;
	checkPassengerRailPass: boolean;
	/**
	 * ČD's bits, as its OneTicket uses them, on ČD's tickets and on OneTickets
	 * whoever issued them; null for anyone else, whose bits mean what that
	 * issuer says. The one seen set on the samples is the fare discount bit,
	 * on OneTickets whose face prints a discount.
	 */
	cd: SsbCdInformationFlags | null;
	/** The bits set that nothing above names, zero where there are none. */
	otherBits: number;
}

export interface SsbCdInformationFlags {
	checkFareDiscounts: boolean;
	securePaper: boolean;
	checkInCard: boolean;
	zoneTravelDocument: boolean;
	containsZoneComponent: boolean;
	additionalPaymentTicket: boolean;
	reservationOnlyTicket: boolean;
}

export interface SsbCdOneTicket extends SsbCommon {
	kind: 'cd-oneticket';
	returnIncluded: boolean;
	validityStart: string;
	validityEnd: string;
	departureStation: SsbStation | null;
	arrivalStation: SsbStation | null;
	/** Twelve bits after the free text, zero on every sample seen. */
	sjtTimestamp: number;
}

export interface SsbKeycard {
	kind: 'ns-keycard';
	version: number;
	cardId: string;
	numAdults: number;
	numChildren: number;
	specimen: boolean;
	travelClass: number;
	extraText: string;
	stationUic: number;
	issuingDate: string;
	validityStart: string;
	validityEnd: string;
	numTravelDays: number;
	productCode: number;
	productName: string;
	unidentified: UnidentifiedField[];
}

const NS_PRODUCTS: Record<number, string> = {
	1: 'Keycard',
	2: 'Jaarpas passage',
	3: 'Kwartaalpas passage',
	4: 'Dagpas',
	5: 'Dagpas groep',
	6: 'Preprinted ATB',
	7: 'Uitstel van Betaling',
	8: 'Meereiskaart Spoordeelweken',
	9: 'Landencoupon',
	12: 'Thalys Employee Pass',
	14: 'Eurail Pass Cover',
	15: 'Interrail Pass Cover',
	16: 'Boekenweekgeschenk',
	17: 'Dagpas Speciaal',
	18: 'Keycard Speciaal',
	19: 'Weekend passage',
	20: 'Charter Dagpas RPR',
	21: 'NMBS Trainkaarten',
	25: 'Exit recht',
	26: 'Evenement',
	27: 'Maandpas passage',
	28: 'Halfjaarpas passage',
	29: 'Dagpas groep (dynamisch)',
	30: 'Weekpas',
	33: 'Dagpas avond'
};

const SNCF_RICS = 1187;
const CD_RICS = 1154;
const BENERAIL_RICS = 3018;

const TICKET_TYPE_NAMES: Record<number, string> = {
	1: 'Integrated reservation ticket',
	2: 'Non-reservation ticket',
	3: 'Group ticket',
	4: 'Pass',
	21: 'NS Keycard',
	24: 'ČD OneTicket'
};

/**
 * SSB stores only the last digit of the year; resolve it to the most recent
 * matching year that is not in the future. The field is four bits wide, so a
 * corrupt record can hold something that is not a digit at all; there is
 * nothing to resolve then, and this year is the least misleading answer.
 */
function resolveYear(digit: number, now: Date): number {
	return lastDigitYear(digit, now) ?? now.getUTCFullYear();
}

/** The Keycard body past the station, up to the signature. */
export const KEYCARD_UNIDENTIFIED: readonly Range[] = [
	[384, 437, 'Past the station and up to the signature, counted from the end of the header; all zero on the card seen.']
];

function parseKeycard(d: Bits, now: Date): SsbKeycard {
	const issuing = dayOfYearUtc(resolveYear(d.int(105, 109), now), d.int(109, 118));
	const validityStart = plusDays(issuing, d.int(129, 138));
	const validityEnd = plusDays(issuing, d.int(138, 150));

	const stationId = d.int(367, 384);
	const productCode = d.int(118, 125);

	return {
		kind: 'ns-keycard',
		version: d.int(125, 129),
		cardId: d.str(21, 105),
		numAdults: d.int(0, 7),
		numChildren: d.int(7, 14),
		// the flag is inverted here compared to other SSB ticket types
		specimen: !d.bool(14),
		travelClass: d.int(15, 21),
		extraText: d.str(157, 367),
		stationUic: stationId ? 8400000 + stationId : 0,
		issuingDate: isoDate(issuing),
		validityStart: isoDate(validityStart),
		validityEnd: isoDate(validityEnd),
		numTravelDays: d.int(150, 157),
		productCode,
		productName: NS_PRODUCTS[productCode] ?? `Product ${productCode}`,
		unidentified: unidentifiedBits(d, KEYCARD_UNIDENTIFIED)
	};
}

/**
 * A 30 bit station number as a UIC location code, or null where it is not
 * one. The top bits can carry something other than the code, hence the
 * modulo; what is left has to be seven digits under a country code the UIC
 * reference data knows.
 */
function uicLocation(value: number): string | null {
	const code = value % 10000000;
	return code >= 1000000 && isUicCountry(Math.floor(code / 100000)) ? String(code) : null;
}

/** Five ASCII-6 characters that read as a station code, or null. */
function alphaCode(d: Bits, start: number): string | null {
	let s = '';
	for (let i = start; i < start + 30; i += 6) s += String.fromCharCode(d.int(i, i + 6) + 0x20);
	return /^[A-Z0-9 ]{5}$/.test(s) && s.trim() ? s.trim() : null;
}

/** Both stations as UIC codes, or null unless both are plausible ones. */
function numericPair(d: Bits, start: number): { from: SsbStation; to: SsbStation } | null {
	const from = uicLocation(d.int(start, start + 30));
	const to = uicLocation(d.int(start + 30, start + 60));
	return from && to ? { from: { value: from, type: 'uic' }, to: { value: to, type: 'uic' } } : null;
}

/** Both stations as ASCII-6 codes, or null unless both read as one. */
function alphaPair(d: Bits, start: number): { from: SsbStation; to: SsbStation } | null {
	const from = alphaCode(d, start);
	const to = alphaCode(d, start + 30);
	return from && to ? { from: { value: from, type: 'other' }, to: { value: to, type: 'other' } } : null;
}

/**
 * Station pair layout shared by the non-reservation, group and reservation
 * records; the field offsets differ per record so they are passed in.
 *
 * B.12 disagrees with itself about the flag in front of the pair. Its record
 * tables (7.2.2.1 to 7.2.2.3) have 0 as numeric and 1 as "Bilateral
 * AlphaNum"; the station encoding prose after them has 1 as numerical and 0
 * as alphanumerical, two 30 bit values either way. The tickets seen side with
 * the prose: CFL and ČD tickets with the flag set carry two UIC codes in the
 * full 30 bits, sometimes with other bits above the code, and read as text
 * they are mojibake. So with the flag set the pair is read as numbers where
 * both are plausible UIC codes and as ASCII-6 text where they are not.
 *
 * With the flag clear the tables' layout applies: a four bit code list and
 * two 28 bit codes, which is how SNCF writes it, list 1 being UIC. ČD writes
 * the flag clear too, but leaves the list at 0 and writes the same two 30
 * bit numbers as with the flag set, so for ČD alone a list of 0 is read as
 * no list at all. Benerail writes its mnemonics as text whatever the flag
 * says.
 */
function stations(
	d: Bits,
	issuerRics: number,
	flagBit: number,
	start: number
): { from: SsbStation; to: SsbStation } {
	const mid = start + 30;
	const end = start + 60;
	if (issuerRics === BENERAIL_RICS) {
		return {
			from: { value: d.str(start, mid), type: 'benerail' },
			to: { value: d.str(mid, end), type: 'benerail' }
		};
	}
	const codeTable = d.int(start, start + 4);
	if (!d.bool(flagBit) && (codeTable !== 0 || issuerRics !== CD_RICS)) {
		const numStart = start + 4;
		const numMid = numStart + 28;
		const type = codeTable === 1 ? 'uic' : 'other';
		return {
			from: { value: String(d.int(numStart, numMid)), type },
			to: { value: String(d.int(numMid, numMid + 28)), type }
		};
	}
	const read = numericPair(d, start) ?? alphaPair(d, start);
	// neither reading holds up: show the numbers as they stand, as codes of
	// the issuer's own rather than as stations they may not be
	return (
		read ?? {
			from: { value: String(d.int(start, mid)), type: 'other' },
			to: { value: String(d.int(mid, end)), type: 'other' }
		}
	);
}

/** Fields shared by all standard SSB ticket records. */
function common(
	d: Bits,
	issuingDate: Date,
	extraText: string,
	informationMessage: number,
	cdBits: boolean
): SsbCommon {
	return {
		specimen: d.bool(14),
		numAdults: d.int(0, 7),
		numChildren: d.int(7, 14),
		travelClass: d.int(15, 21),
		pnr: d.str(21, 105),
		issuingDate: isoDate(issuingDate),
		extraText,
		informationMessage,
		informationFlags: informationFlags(informationMessage, cdBits)
	};
}

function issuingDateOf(d: Bits, now: Date): Date {
	return dayOfYearUtc(resolveYear(d.int(105, 109), now), d.int(109, 118));
}

/** SNCF's retail channel codes, as zuegli names them. */
export const SNCF_RETAIL_CHANNELS: Record<string, string> = {
	'00': 'Other',
	'01': 'Distributeur de Billets Régionaux',
	'02': 'buraliste Novater',
	'03': 'BLS+',
	'04': 'PVM',
	'05': 'TAPAS'
};

/** SNCF's binary fields in the open text area, bits 212 to 434. */
function parseSncf(d: Bits): SsbSncfData {
	const zones: number[] = [];
	// a 64 bit map whose lowest bit is zone 1
	for (let zone = 1; zone <= 64; zone++) if (d.bit(360 - zone)) zones.push(zone);
	return {
		networkId: d.int(212, 236),
		contractProvider: d.int(236, 244),
		tariffCode: d.str(244, 268),
		via: d.int(268, 296),
		zones,
		price: d.int(360, 376),
		paymentMethod: d.int(376, 387),
		retailChannel: d.str(387, 399),
		distanceKm: d.int(399, 415),
		terminalId: d.str(415, 433),
		routeConstraint: d.bool(433)
	};
}

/** Hints for the ČD blocks that are seen but not read. */
const CD_BLOCK_HINTS: Record<string, string> = {
	T: 'Key T, zero on every ticket seen.',
	K: 'Key K, a single digit on the tickets seen.'
};

/**
 * ČD's open text blocks. C and D are read as zuegli reads them, a price in
 * haléř and a distance in km, and V is the UPOK number printed beside the
 * issuing stamp. Anything else is listed as it stands.
 */
function parseCd(text: string): SsbCdData | null {
	if (!text) return null;
	const blocks = text.split(',');
	const out: SsbCdData = { price: null, distanceKm: null, upok: null, unidentified: [] };
	const hints: [number, string][] = [];
	blocks.forEach((block, i) => {
		const key = block[0];
		const value = block.slice(1).replace(/^=/, '');
		const number = /^\d+$/.test(value) ? Number(value) : null;
		if (key === 'C' && number !== null) out.price = number;
		else if (key === 'D' && number !== null) out.distanceKm = number;
		else if (key === 'V' && number !== null) out.upok = value;
		else hints.push([i, CD_BLOCK_HINTS[key] ?? 'A block whose key is not known.']);
	});
	out.unidentified = unidentifiedFields(blocks, hints);
	return out;
}


function parseNonReservation(d: Bits, issuerRics: number, now: Date): SsbNonReservationTicket {
	const issuing = issuingDateOf(d, now);
	const st = stations(d, issuerRics, 137, 138);
	const sncf = issuerRics === SNCF_RICS ? parseSncf(d) : null;
	const text = sncf ? '' : d.str(212, 434);
	const cd = issuerRics === CD_RICS ? parseCd(text) : null;
	return {
		kind: 'non-reservation',
		...common(d, issuing, cd ? '' : text, d.int(198, 212), issuerRics === CD_RICS),
		returnIncluded: d.bool(118),
		validityStart: isoDate(plusDays(issuing, d.int(119, 128))),
		validityEnd: isoDate(plusDays(issuing, d.int(128, 137))),
		departureStation: st.from,
		arrivalStation: st.to,
		sncf,
		cd
	};
}

function parseReservation(d: Bits, issuerRics: number, now: Date): SsbReservationTicket {
	const issuing = issuingDateOf(d, now);
	const st = stations(d, issuerRics, 120, 121);
	const departureDate = plusDays(issuing, d.int(181, 190));
	return {
		kind: 'reservation',
		...common(d, issuing, d.str(274, 436), d.int(260, 274), issuerRics === CD_RICS),
		subType: d.int(118, 120),
		departure: `${isoDate(departureDate)}T${timeOfDay(d.int(190, 201))}`,
		departureStation: st.from,
		arrivalStation: st.to,
		trainNumber: d.str(201, 231),
		coachNumber: d.int(231, 241),
		seatNumber: d.str(241, 259),
		overbooked: d.bool(259)
	};
}

function parseGroup(d: Bits, issuerRics: number, now: Date): SsbGroupTicket {
	const issuing = issuingDateOf(d, now);
	const st = stations(d, issuerRics, 137, 138);
	return {
		kind: 'group',
		...common(d, issuing, d.str(292, 436), d.int(278, 292), issuerRics === CD_RICS),
		returnIncluded: d.bool(118),
		validityStart: isoDate(plusDays(issuing, d.int(119, 128))),
		validityEnd: isoDate(plusDays(issuing, d.int(128, 137))),
		departureStation: st.from,
		arrivalStation: st.to,
		groupLeader: d.str(198, 270),
		countermark: d.int(270, 278)
	};
}

/** The reservation record's sub-types, B.12 7.2.2.1. */
export const RESERVATION_SUBTYPES: Record<number, string> = {
	0: 'Reservation',
	1: 'Integrated reservation ticket',
	2: 'Boarding pass'
};

/** The pass record's sub-types, B.12 7.2.2.4. */
export const PASS_SUBTYPES: Record<number, string> = {
	1: 'Interrail',
	2: 'Eurail Europe',
	3: 'Eurail Overseas'
};

/**
 * The zone codes a pass can carry in place of a country, B.12 7.2.2. Codes
 * below 100 are UIC country codes.
 */
export const PASS_ZONES: Record<number, string> = {
	100: 'All countries participating in Eurail/InterRail Pass',
	101: 'Belgium, Luxembourg, Netherlands (Benelux)',
	102: 'Denmark, Finland, Norway, Sweden (Scandinavia)',
	103: 'Croatia, Slovenia',
	104: 'Montenegro, Serbia',
	105: 'Italy, Superfast (Italy Plus)',
	106: 'Greece, Superfast (Greece Plus)',
	107: 'Superfast (Italy, Greece)',
	108: 'Minoan Lines (Italy, Greece)'
};

/** A pass's country code, or the zone it stands for above 99. */
export function passCountryName(code: number): string {
	return code > 99 ? (PASS_ZONES[code] ?? `zone ${code}`) : uicCountryName(code);
}

function parsePass(d: Bits, issuerRics: number, now: Date): SsbPass {
	const issuing = issuingDateOf(d, now);
	const countries: number[] = [d.int(145, 152)];
	for (const start of [152, 159, 166, 173]) {
		const c = d.int(start, start + 7);
		if (c) countries.push(c);
	}
	return {
		kind: 'pass',
		...common(d, issuing, d.str(195, 435), d.int(181, 195), issuerRics === CD_RICS),
		subType: d.int(118, 120),
		// B.12: 0 is an open date, for a pass still to be activated
		validityStart: d.int(120, 129) ? isoDate(plusDays(issuing, d.int(120, 129))) : null,
		validityEnd: isoDate(plusDays(issuing, d.int(129, 138))),
		travelDays: d.int(138, 145),
		countries,
		twoPages: d.bool(180)
	};
}

/** B.12's two checks. */
const B12_CHECKS = 0x0001 | 0x0002;
/** ČD's further checks, as its OneTicket uses them. */
const CD_CHECKS = 0x0080 | 0x0100 | 0x0200 | 0x0400 | 0x0800 | 0x1000 | 0x2000;

/** The information message as flags, naming ČD's bits only where they are ČD's. */
function informationFlags(value: number, cdBits: boolean): SsbInformationFlags {
	return {
		checkPassengerId: !!(value & 0x0001),
		checkPassengerRailPass: !!(value & 0x0002),
		cd: cdBits
			? {
					checkFareDiscounts: !!(value & 0x0080),
					securePaper: !!(value & 0x0100),
					checkInCard: !!(value & 0x0200),
					zoneTravelDocument: !!(value & 0x0400),
					containsZoneComponent: !!(value & 0x0800),
					additionalPaymentTicket: !!(value & 0x1000),
					reservationOnlyTicket: !!(value & 0x2000)
				}
			: null,
		otherBits: value & ~(B12_CHECKS | (cdBits ? CD_CHECKS : 0))
	};
}

/** A ČD station number with its check digit, as the UIC code it stands for. */
function cdStation(value: number): SsbStation | null {
	return value ? { value: String(5400000 + Math.floor(value / 10)), type: 'uic' } : null;
}

/**
 * ČD's OneTicket (jedna jízdenka), the Czech integrated tariff, ticket type
 * 24. Issued by České dráhy and by the other carriers in the scheme, which
 * is why the issuer is not part of the test.
 *
 * The PNR field carries the SJT number printed on the face. Everything here
 * was checked against a pair of printed tickets: their SJT numbers, issuing
 * dates, validity, passenger count and class all match, and the one flag set
 * is the fare discount bit on tickets that print a discount.
 *
 * The stations sit where the non-reservation record has them, two 30 bit
 * numbers from bit 138, but each holds ČD's own five digit station number
 * followed by a check digit rather than a UIC code. ČD's UIC codes are that
 * number under country code 54, which a ticket whose face prints both bears
 * out. zuegli reads them from bits 121 to 181, which overlaps the validity
 * fields the same tickets confirm.
 */
function parseCdOneTicket(d: Bits, now: Date): SsbCdOneTicket {
	const issuing = issuingDateOf(d, now);
	return {
		kind: 'cd-oneticket',
		...common(d, issuing, d.str(212, 422), d.int(198, 212), true),
		returnIncluded: d.bool(118),
		validityStart: isoDate(plusDays(issuing, d.int(119, 128))),
		validityEnd: isoDate(plusDays(issuing, d.int(128, 137))),
		departureStation: cdStation(d.int(138, 168)),
		arrivalStation: cdStation(d.int(168, 198)),
		sjtTimestamp: d.int(422, 434)
	};
}

/**
 * ZSSK (Slovakia), which writes the SSB header with version 15, the value
 * Appendix B reserves for domestic use, over a body of its own. The seal slot
 * holds a 40 byte r and s and then zeroes.
 */
const ZSSK_RICS = 1156;
const DOMESTIC_VERSION = 15;

/**
 * ZSSK's domestic body, counted from the end of the header like the other
 * records here. Nothing in it is read: the hints say what lines up with the
 * printed face of the one ticket seen, which is not enough to place a field.
 */
export const ZSSK_UNIDENTIFIED: readonly Range[] = [
	[0, 5, 'Not identified.'],
	[5, 14, "Possibly the issuing day, as a day of the year: on the ticket seen it gives the face's issuing date."],
	[14, 262, 'Not identified. Mostly zero on the ticket seen.'],
	[262, 270, "Possibly the fare in cents: on the ticket seen it gives the face's total."],
	[270, 326, 'Not identified. Zero on the ticket seen.'],
	[
		326,
		376,
		'Ends with the long ticket number the face prints, as a binary number; where it starts is not established.'
	],
	[376, 398, 'Not identified. Zero on the ticket seen.'],
	[398, 416, 'Ends with the six digit number the face prints beside the fare.'],
	[416, 437, 'Not identified.']
];

export function isSsb(data: Uint8Array): boolean {
	if (data.length < 114) return false;
	const version = (data[0] >> 4) & 0x0f;
	const issuer = ((data[0] & 0x0f) << 10) | (data[1] << 2) | (data[2] >> 6);
	const domestic = version === DOMESTIC_VERSION && issuer === ZSSK_RICS;
	if (version !== 2 && version !== 3 && !domestic) return false;
	// SSB is bit-packed binary with a raw signature; an all-printable payload
	// is some issuer's own ASCII format (e.g. Renfe) that happens to start
	// with a byte whose top nibble looks like a version.
	return data.some((b) => b < 0x20 || b > 0x7e);
}

export function parseSsb(data: Uint8Array, now: Date = new Date()): SsbEnvelope {
	if (!isSsb(data)) throw new Error('not an SSB barcode');
	const signatureOffset = data.length - 56;
	const d = new Bits(data.subarray(0, signatureOffset));

	const version = d.int(0, 4);
	const issuerRics = d.int(4, 18);
	const keyId = d.int(18, 22);
	const ticketType = d.int(22, 27);
	const body = d.slice(27);

	const envelope: SsbEnvelope = {
		version,
		issuerRics,
		keyId,
		ticketType,
		ticketTypeName: TICKET_TYPE_NAMES[ticketType] ?? `Type ${ticketType}`,
		data: null,
		bodyHex: hex(body.bytes)
	};

	if (version === DOMESTIC_VERSION) {
		// isSsb lets this version through for ZSSK alone, and its body is not
		// one of B.12's, so none of the layouts below apply
		envelope.ticketTypeName = 'ZSSK domestic ticket';
		envelope.unsupported = 'ZSSK domestic record, whose layout is not published';
		envelope.unidentified = unidentifiedBits(body, ZSSK_UNIDENTIFIED);
		return envelope;
	}

	// NS (RICS 1184) and DB (1080) use ticket type 21 for Keycards.
	if (ticketType === 21 && (issuerRics === 1184 || issuerRics === 1080)) {
		envelope.data = parseKeycard(body, now);
	} else if (ticketType === 1) {
		envelope.data = parseReservation(body, issuerRics, now);
	} else if (ticketType === 2) {
		envelope.data = parseNonReservation(body, issuerRics, now);
	} else if (ticketType === 3) {
		envelope.data = parseGroup(body, issuerRics, now);
	} else if (ticketType === 4) {
		envelope.data = parsePass(body, issuerRics, now);
	} else if (ticketType === 24) {
		envelope.data = parseCdOneTicket(body, now);
	} else {
		envelope.unsupported = `SSB ticket type ${ticketType} is not decoded yet`;
	}

	return envelope;
}
