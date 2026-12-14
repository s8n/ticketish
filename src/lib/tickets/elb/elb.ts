// SPDX-FileCopyrightText: 2026 ave
// SPDX-License-Identifier: MIT OR EUPL-1.2

/**
 * ELB, the Element List Barcode, specified in ERA TAP TSI technical document
 * B.12 section 8 (ERA-REC-122/TD/02 v2.0).
 *
 * A fixed-width ASCII record of 85 characters for a one segment trip and 121
 * for a two segment one, every element drawn from A-Z and 0-9. It was defined
 * by SNCF for ATB printers that could not manage a real 2D symbol, which is
 * why B.12 describes it as PDF417 only, "not a real 2D barcode, but a stack
 * of 1D-barcodes". In practice it also turns up in Aztec on newer e-tickets,
 * so the symbology says nothing about the layout.
 *
 * The record is not SNCF only. Its first three characters are the ID format
 * and the pectab code, then a two character ticket code which is the prefix
 * printed next to the ticket number:
 *
 *   eRIV…  Eurostar, ticket numbers printed as "IV<number>"
 *   eRIZ…  Eurostar, printed as "IZ<number>"
 *   eEDV…  SNCF card stock, printed as "DV<number>"
 *
 * Characters 23 to 32 are what B.12 calls non-used digits, and Eurostar uses
 * them. On its tickets 24 to 27 are a RICS company code, 0019 for Eurostar,
 * the same number the face prints as "Carrier 0019" or "CIV 0019", and that
 * is read as `carrier`. Character 23 reads like a flag and 28 to 32 like a
 * system tag, but neither is known, so they are listed as unidentified. The
 * other tickets seen have zeros there.
 *
 * B.12 states ELB has no seal, and recommends against it for new work. Some
 * issuers add one anyway: records of 165 characters carry a one segment trip
 * followed by an 80 character block, which also puts them past the 144 byte
 * maximum the specification gives. The block uses sixteen letters, A to J and
 * R to W, which are the hex digits 0 to 9 and A to F moved 17 places up the
 * ASCII table. Moved back it is 40 bytes, the size of the r and s pair of a
 * DSA or ECDSA signature over a 160 bit group, so it is read as a signature
 * and kept as `signature`. What it signs, and with which key, is not known,
 * and nothing here verifies it.
 *
 * Offsets here were first established by reading barcodes against the printed
 * face of the same ticket, and later checked against B.12's element table,
 * which agreed and named the fields the earlier work could not place: the
 * specimen flag, the barcode version and ticket sequence, the passenger
 * counts, and the dates.
 *
 * The specimen flag is read but not believed. B.12 calls 1 a real ticket and
 * 0 a specimen, and genuine Eurostar and SNCF card tickets that were
 * travelled on write 0, so a 0 says nothing about whether the ticket is real.
 */
import { ascii, isPrintableAscii } from '../bytes.ts';
import { dayOfYearDate, dayOfYearOnOrAfter, isDayOfYear, lastDigitYear } from '../dates.ts';
import { meaningful, unpad } from '../format.ts';
import { unidentifiedChars, type Range, type UnidentifiedField } from '../unidentified.ts';

export interface ElbSegment {
	/** Five character station mnemonic, the same space SNCF e-billets use. */
	departureStation: string;
	arrivalStation: string;
	/** Leading zeros stripped: the field is five digits plus a blank. */
	trainNumber: string;
	/** Per-train anti-fraud code. Repeats the train number on some issuers. */
	securityCode: string | null;
	/** Day of the year, 1 January = 1. */
	departureDay: number | null;
	/** The above resolved against the year, which the record only half gives. */
	departureDate: string | null;
	coach: string;
	seat: string;
	/** "1" or "2", or a fare letter such as "H". */
	travelClass: string;
	/** Four blanks means a full fare ticket. */
	tariffCode: string | null;
	/** Extra services or conditions, e.g. non-exchangeable. */
	classOfService: string | null;
}

export interface ElbTicket {
	/** Pectab code: "R" on the Eurostar records, "E" on the SNCF card stock. */
	pectab: string;
	/** Two characters, printed before the ticket number, e.g. "IV". */
	ticketCode: string;
	/** Booking reference, printed as "PNR" or "Dossier". */
	pnr: string;
	/** The TCN, printed as the ticket number. */
	ticketNumber: string;
	/**
	 * Whether the specimen flag reads as one: B.12 calls 1 a real ticket and 0
	 * a specimen. Genuine tickets write 0 as well, so this is what the record
	 * says rather than what the ticket is, and nothing treats it as a specimen.
	 */
	specimen: boolean;
	/** Which element layout the record uses, for readers that care. */
	barcodeVersion: string;
	/** Ticket x of y, from the two digit sequence field. */
	ticketInSequence: number | null;
	ticketsInSequence: number | null;
	/** Frequent traveller and similar. Blank on every sample seen. */
	travelerType: string | null;
	numAdults: number | null;
	numChildren: number | null;
	/** The year's last digit, which is all the record carries of it. */
	yearDigit: string;
	/** The decade assumed for that digit; null when the digit is not one. */
	year: number | null;
	/** Date of issue, from the emission day of the year. */
	issuedDate: string | null;
	validFrom: string | null;
	validUntil: string | null;
	/** One entry for a single leg, two for an out and back. */
	segments: ElbSegment[];
	/** Issuer added block past the end of the specified record, as written. */
	seal: string | null;
	/** The seal moved back from its letters to bytes, where it is in that form. */
	signature: Uint8Array | null;
	/**
	 * Characters 24 to 27 as a RICS company code, where they are four digits
	 * and not all zero. Eurostar writes its own code there.
	 */
	carrier: string | null;
	/** The parts of the header no field reads, all inside B.12's non-used digits. */
	unidentified: UnidentifiedField[];
}

/** Everything ahead of the first segment. */
const HEADER_SIZE = 49;
/** One trip segment, so 85 is the shortest complete record. */
const SEGMENT_SIZE = 36;
const MIN_LENGTH = HEADER_SIZE + SEGMENT_SIZE;
const TWO_SEGMENTS = HEADER_SIZE + 2 * SEGMENT_SIZE;

/**
 * Who issued an ELB ticket, from its ticket code: the prefix printed beside
 * the ticket number. Eurostar tickets are SNCF stock and carry its logo, and
 * also name Eurostar by company code in `carrier`, which tickets on other
 * stock leave as zeros.
 */
export function elbIssuer(ticketCode: string): string {
	return ({ IV: 'Eurostar', IZ: 'Eurostar', DV: 'SNCF' } as Record<string, string>)[ticketCode] ?? 'ELB ticket';
}

/**
 * A segment's class as a label. "1" and "2" are the only codes seen that mean
 * a class; anything else is a fare letter (e.g. "H") and is shown as printed.
 */
export function elbClassLabel(code: string): string | null {
	const trimmed = code.trim();
	if (!trimmed) return null;
	return ({ '1': '1st class', '2': '2nd class' } as Record<string, string>)[trimmed] ?? trimmed;
}

/**
 * Whether the validity period cannot be taken at its word, because it starts
 * after the outward departure. Some tickets carry validity days that fit no
 * reading of the journey they are for, and a period that opens after the
 * train has left is one of them.
 */
export function elbValidityDoubtful(ticket: ElbTicket): boolean {
	const departure = ticket.segments[0]?.departureDate ?? null;
	return ticket.validFrom !== null && departure !== null && ticket.validFrom > departure;
}

export function isElb(data: Uint8Array): boolean {
	if (data.length < MIN_LENGTH) return false;
	if (!isPrintableAscii(data)) return false;
	const s = ascii(data);
	return (
		s[0] === 'e' &&
		// pectab plus the two character ticket code
		/^[A-Z]{3}$/.test(s.slice(1, 4)) &&
		/^\d{9}$/.test(s.slice(10, 19)) &&
		// the first segment's two station mnemonics, then its train number
		/^[A-Z]{10}$/.test(s.slice(49, 59)) &&
		/^\d{5}$/.test(s.slice(59, 64))
	);
}


/**
 * Characters 23 to 32, which B.12 leaves unused, less the carrier code where
 * one is read. The hints describe the tickets seen.
 */
const FLAG: Range = [
	23,
	24,
	'B.12 leaves it unused. 1 on the tickets seen that name a carrier, 0 on most others.'
];
const CARRIER: Range = [
	24,
	28,
	"Where Eurostar tickets put the carrier's company code. Zeros on the other tickets seen."
];
const TAG: Range = [
	28,
	33,
	'B.12 leaves it unused. Letters and digits like a system tag on the tickets that name a carrier, zeros on the others seen.'
];

/**
 * A seal written as hex digits shifted 17 places up the ASCII table, so 0 to
 * 9 become A to J and A to F become R to W, turned back into the bytes.
 */
function shiftedHex(seal: string | null): Uint8Array | null {
	if (!seal || seal.length % 2 !== 0 || !/^[A-JR-W]+$/.test(seal)) return null;
	const hex = [...seal].map((c) => String.fromCharCode(c.charCodeAt(0) - 17)).join('');
	return Uint8Array.from({ length: hex.length / 2 }, (_, i) =>
		parseInt(hex.slice(2 * i, 2 * i + 2), 16)
	);
}

function count(value: string): number | null {
	return /^\d+$/.test(value) ? parseInt(value, 10) : null;
}

/**
 * Characters 4 to 22 of the record: the PNR, the ticket number, the specimen
 * flag, the barcode version and the sequence. The SNCF e-billet lays its
 * first 23 characters out the same way, so it reads them here too.
 */
export function readElbHeader(s: string): {
	pnr: string;
	ticketNumber: string;
	specimen: boolean;
	barcodeVersion: string;
	ticketInSequence: number | null;
	ticketsInSequence: number | null;
} {
	return {
		pnr: s.slice(4, 10),
		ticketNumber: s.slice(10, 19),
		// 0 is a specimen in B.12 and in the e-billet's kaitai spec alike
		specimen: s.slice(19, 20) === '0',
		barcodeVersion: s.slice(20, 21),
		ticketInSequence: count(s.slice(21, 22)),
		ticketsInSequence: count(s.slice(22, 23))
	};
}

/** Day of the year as B.12 writes it, "1/1=1, 2/1=2", or null if unusable. */
function day(value: string): number | null {
	const n = count(value);
	return n !== null && isDayOfYear(n) ? n : null;
}

/**
 * A segment is present when it is not blank and its train number field holds
 * a train, which is what tells a real second leg apart from the seal that
 * some issuers write into the same space.
 */
function hasSegment(s: string, at: number): boolean {
	const block = s.slice(at, at + SEGMENT_SIZE);
	if (block.length < SEGMENT_SIZE || !block.trim()) return false;
	return /^\d{5}/.test(block.slice(10, 16));
}

function parseSegment(s: string, at: number, dated: (day: number | null) => string | null): ElbSegment {
	const departureDay = day(s.slice(at + 20, at + 23));
	return {
		departureStation: s.slice(at, at + 5),
		arrivalStation: s.slice(at + 5, at + 10),
		trainNumber: unpad(s.slice(at + 10, at + 16).trim()),
		securityCode: meaningful(s.slice(at + 16, at + 20)),
		departureDay,
		departureDate: dated(departureDay),
		coach: unpad(s.slice(at + 23, at + 26)),
		seat: unpad(s.slice(at + 26, at + 29)),
		travelClass: s.slice(at + 29, at + 30),
		tariffCode: s.slice(at + 30, at + 34).trim() || null,
		classOfService: s.slice(at + 34, at + 36).trim() || null
	};
}

export function parseElb(data: Uint8Array, now?: Date): ElbTicket {
	if (!isElb(data)) throw new Error('not an ELB record');
	const s = ascii(data);

	const yearDigit = s.slice(39, 40);
	const year = /^\d$/.test(yearDigit) ? lastDigitYear(Number(yearDigit), now) : null;

	const emissionDay = day(s.slice(40, 43));
	const beginDay = day(s.slice(43, 46));
	const endDay = day(s.slice(46, 49));

	// The year digit dates the issue. Travel and validity are days of the year
	// with no year of their own, and they come after the issue, so one earlier
	// in the year than the issue belongs to the year after it; the end of
	// validity likewise follows its start.
	const issuedDate = year !== null && emissionDay !== null ? dayOfYearDate(year, emissionDay) : null;
	const after = (from: string | null) => (value: number | null) => {
		if (value === null || year === null) return null;
		return from ? dayOfYearOnOrAfter(value, from) : dayOfYearDate(year, value);
	};
	const validFrom = after(issuedDate)(beginDay);
	const validUntil = after(validFrom ?? issuedDate)(endDay);

	const segments: ElbSegment[] = [parseSegment(s, HEADER_SIZE, after(issuedDate))];
	if (hasSegment(s, HEADER_SIZE + SEGMENT_SIZE)) {
		segments.push(parseSegment(s, HEADER_SIZE + SEGMENT_SIZE, after(issuedDate)));
	}

	// Whatever follows the segments the record actually carries. Only the
	// longer records have one: a record that fits in two segments' space and
	// has one leg keeps the second segment's space blank, bar a "*" in its
	// last character on SNCF card stock, which is not a seal.
	const sealFrom =
		segments.length === 2 || s.length <= TWO_SEGMENTS ? TWO_SEGMENTS : MIN_LENGTH;
	const seal = s.slice(sealFrom).trim() || null;
	const carrierCode = s.slice(24, 28);
	const carrier = /^\d{4}$/.test(carrierCode) && carrierCode !== '0000' ? carrierCode : null;

	return {
		pectab: s.slice(1, 2),
		ticketCode: s.slice(2, 4),
		...readElbHeader(s),
		travelerType: meaningful(s.slice(33, 35)),
		numAdults: count(s.slice(35, 37)),
		numChildren: count(s.slice(37, 39)),
		yearDigit,
		year,
		issuedDate,
		validFrom,
		validUntil,
		segments,
		seal,
		signature: shiftedHex(seal),
		carrier,
		unidentified: unidentifiedChars(s, carrier ? [FLAG, TAG] : [FLAG, CARRIER, TAG])
	};
}
