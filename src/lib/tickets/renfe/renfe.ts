// SPDX-FileCopyrightText: 2026 ave
// SPDX-License-Identifier: MIT OR EUPL-1.2

/**
 * Spanish rail ticket barcodes, and Renfe's own block inside them.
 *
 * Not a UIC format. The long form, an Aztec, is the common Spanish ticket
 * barcode that ADIF specifies in section 7.3.2.5 of its Network Statement
 * 2026: 516 characters of fixed width printable ASCII.
 *
 *     0  ticket number (13)        58  combined ticket (2)
 *    13  issuer's UIC code (5)     60  intermediate station (7)
 *    18  train (5)                 67  reserved for ADIF, all "0" (33)
 *    23  date, dd/mm/yyyy (10)    100  operator's own block, "0" filled (316)
 *    33  time, HH:MM (5)          416  base64 DSA signature, "~" padded (100)
 *    38  departure station (7)
 *    45  arrival station (7)
 *    52  coach (3)
 *    55  seat (3)
 *
 * Stations are UIC codes with "00" where the country code would be. The
 * operator's block is Renfe's or Ouigo's; Renfe's is the short block below,
 * which Renfe also prints on its own as a QR code, and which is only read as
 * one where the issuer is Renfe. Its layout is train-barcode-kaitai-spec's
 * `spain/renfe.ksy` (CC0), as the long form's is its `spain/spain.ksy`.
 */
import { ascii, isPrintableAscii } from '../bytes.ts';
import { calendarDate } from '../dates.ts';
import { unidentifiedChars, type Range, type UnidentifiedField } from '../unidentified.ts';

export interface RenfeTicket {
	/** "aztec" carries both blocks; "qr" is the short second block only. */
	variant: 'aztec' | 'qr';
	ticketNumber: string;
	/** The issuer's UIC company code, long form only: 1071 is Renfe. */
	companyCode?: string;
	trainNumber: string;
	/** ISO date of departure */
	departureDate: string;
	/** HH:MM local departure time, only present in the long form */
	departureTime?: string;
	originCode?: string;
	destinationCode?: string;
	/** The intermediate station, long form only, where there is one. */
	viaCode?: string;
	/**
	 * The long form's two character combined ticket field, "00" on the
	 * tickets seen. The specification names it and says no more.
	 */
	combinedTicket?: string;
	coach: string;
	seat: string;
	/** Renfe "localizador" booking reference */
	bookingReference: string;
	/**
	 * The code printed as "Combinado Cercanías", for the Cercanías journey
	 * to or from the station that comes with a long distance ticket; empty
	 * when the barcode carries none.
	 */
	combinadoCercanias: string;
	/** The long form's signature, base64, its "~" padding taken off. */
	signature?: string;
	/** What no field reads, counted in characters from the start of the barcode. */
	unidentified: UnidentifiedField[];
}

/** Renfe's UIC company code, the issuer whose block this parser reads. */
export const RENFE = '1071';

/** Where ADIF's reserved run, the operator's block and the signature sit in the long form. */
const RESERVED = 67;
const OPERATOR_BLOCK = 100;
const SIGNATURE = 416;

const DIGITS = /^\d+$/;

const stripZeros = (s: string) => s.replace(/^0+/, '') || '0';

/** A zero padded station code, or undefined where the field is all zeros. */
function station(field: string): string | undefined {
	if (!DIGITS.test(field) || /^0+$/.test(field)) return undefined;
	return stripZeros(field);
}

/** The short block's ranges no field reads, from the start of the block. */
const SHORT_UNIDENTIFIED: readonly Range[] = [
	[
		40,
		43,
		'Three digits, the same on every ticket seen. The fare, the class and something about the arrival are candidates, none of them confirmed.'
	]
];

/** The ranges, moved to where the block starts. */
const shifted = (ranges: readonly Range[], by: number): Range[] =>
	ranges.map(([start, end, hint]) => [start + by, end + by, hint]);

/** The short block without and with its ".." and Combinado Cercanías code. */
const SHORT = 49;
const SHORT_WITH_CODE = 56;

/** ddmmyy or dd/mm/yyyy to ISO, or null for a date that is not one. */
function toIsoDate(value: string): string | null {
	const slashed = value.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
	if (slashed) return calendarDate(+slashed[3], +slashed[2], +slashed[1]);
	const compact = value.match(/^(\d{2})(\d{2})(\d{2})$/);
	if (compact) return calendarDate(2000 + +compact[3], +compact[2], +compact[1]);
	return null;
}

/**
 * The short block, also issued on its own as a QR code: ticket number,
 * departure and arrival station, date, train, coach, seat, three characters
 * not yet read, the localizador and, after "..", the Combinado Cercanías code
 * where there is one.
 */
function parseBlockB(b: string): Omit<RenfeTicket, 'variant' | 'unidentified'> | null {
	if (b.length < SHORT) return null;
	const ticketNumber = b.slice(0, 13);
	const date = toIsoDate(b.slice(23, 29));
	if (!DIGITS.test(ticketNumber) || !date) return null;
	return {
		ticketNumber,
		trainNumber: stripZeros(b.slice(29, 34)),
		departureDate: date,
		originCode: station(b.slice(13, 18)),
		destinationCode: station(b.slice(18, 23)),
		coach: stripZeros(b.slice(34, 37)),
		seat: b.slice(37, 40).trim(),
		bookingReference: b.slice(43, 49).trim(),
		combinadoCercanias: b.slice(49, 51) === '..' ? b.slice(51, 56).trim() : ''
	};
}

/** The long form's head: a 13-digit ticket number, then a dd/mm/yyyy date. */
const isLongForm = (s: string) =>
	s.length >= 156 && DIGITS.test(s.slice(0, 13)) && /^\d{2}\/\d{2}\/\d{4}$/.test(s.slice(23, 33));

/** The short form, with or without its Combinado Cercanías code. */
const isShortForm = (s: string) =>
	(s.length === SHORT || (s.length === SHORT_WITH_CODE && s.slice(SHORT, SHORT + 2) === '..')) &&
	parseBlockB(s) !== null;

export function isRenfe(data: Uint8Array): boolean {
	if (!isPrintableAscii(data)) return false;
	const s = ascii(data);
	return isShortForm(s) || isLongForm(s);
}

export function parseRenfe(data: Uint8Array): RenfeTicket {
	if (!isPrintableAscii(data)) throw new Error('not a Renfe barcode');
	const s = ascii(data);

	if (isShortForm(s)) {
		return { variant: 'qr', ...parseBlockB(s)!, unidentified: unidentifiedChars(s, SHORT_UNIDENTIFIED) };
	}

	const date = isLongForm(s) ? toIsoDate(s.slice(23, 33)) : null;
	if (!date) throw new Error('not a Renfe barcode');
	const companyCode = stripZeros(s.slice(13, 18));
	// another operator's block, Ouigo's, is laid out differently
	const block =
		companyCode === RENFE ? parseBlockB(s.slice(OPERATOR_BLOCK, OPERATOR_BLOCK + SHORT_WITH_CODE)) : null;
	const operator: Operator = block ? 'renfe' : companyCode === RENFE ? 'unreadable' : 'other';

	return {
		variant: 'aztec',
		ticketNumber: s.slice(0, 13),
		companyCode,
		trainNumber: stripZeros(s.slice(18, 23)),
		departureDate: date,
		departureTime: s.slice(33, 38),
		originCode: station(s.slice(38, 45)),
		destinationCode: station(s.slice(45, 52)),
		viaCode: station(s.slice(60, 67)),
		combinedTicket: s.slice(58, 60),
		coach: stripZeros(s.slice(52, 55)),
		seat: s.slice(55, 58).trim(),
		bookingReference: block?.bookingReference ?? '',
		combinadoCercanias: block?.combinadoCercanias ?? '',
		signature: s.slice(SIGNATURE).replace(/~+$/, '') || undefined,
		unidentified: unidentifiedChars(s, [...reservedRange(s), ...operatorRanges(s, operator)])
	};
}

/** The run from `start` to `end`, where it holds anything but "0" filling. */
function filling(s: string, start: number, end: number, hint: string): Range[] {
	return end > start && /[^0]/.test(s.slice(start, end)) ? [[start, end, hint]] : [];
}

/** ADIF's reserved characters, listed only where they are not its "0" filling. */
const reservedRange = (s: string): Range[] =>
	filling(
		s,
		RESERVED,
		Math.min(s.length, OPERATOR_BLOCK),
		'Reserved for ADIF, where the specification has "0" filling and every other ticket seen has.'
	);

/** Whose block the long form carries, and whether it could be read. */
type Operator = 'renfe' | 'unreadable' | 'other';

/**
 * The ranges no field reads inside the operator's block. Renfe's block
 * leaves its three unread characters, and the "0" filling after it is listed
 * only where it holds something else. A block under Renfe's code that is not
 * laid out as Renfe's, and any other operator's block, is not read at all.
 */
function operatorRanges(s: string, operator: Operator): Range[] {
	const end = Math.min(s.length, SIGNATURE);
	if (end <= OPERATOR_BLOCK) return [];
	if (operator === 'unreadable') {
		return [[OPERATOR_BLOCK, end, "The operator's block, under Renfe's code but not laid out as Renfe's block is."]];
	}
	if (operator === 'other') {
		return [[OPERATOR_BLOCK, end, "Another operator's block, whose layout is not known here."]];
	}
	return [
		...shifted(SHORT_UNIDENTIFIED, OPERATOR_BLOCK),
		...filling(
			s,
			OPERATOR_BLOCK + SHORT_WITH_CODE,
			end,
			'After Renfe\'s block, where the specification has "0" filling and every other ticket seen has.'
		)
	];
}
