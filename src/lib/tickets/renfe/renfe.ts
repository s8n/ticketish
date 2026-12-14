// SPDX-FileCopyrightText: 2026 ave
// SPDX-License-Identifier: MIT OR EUPL-1.2

/**
 * Renfe ticket barcodes.
 *
 * Not a UIC format: the Aztec payload is fixed-width printable ASCII, padded
 * with "~", ending in a base64 DER signature. It carries two blocks, the
 * second of which is also printed separately as a QR code.
 *
 * The field layout below was derived by mapping a real ticket against its
 * printed contents, so treat unlabelled regions as unknown rather than
 * assuming they are empty.
 */
import { ascii, isPrintableAscii } from '../bytes.ts';
import { calendarDate } from '../dates.ts';

export interface RenfeTicket {
	/** "aztec" carries both blocks; "qr" is the short second block only. */
	variant: 'aztec' | 'qr';
	ticketNumber: string;
	companyCode?: string;
	trainNumber: string;
	/** ISO date of departure */
	departureDate: string;
	/** HH:MM local departure time, only present in the long form */
	departureTime?: string;
	originCode?: string;
	destinationCode?: string;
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
	signature?: string;
}

const DIGITS = /^\d+$/;

const stripZeros = (s: string) => s.replace(/^0+/, '') || '0';

/** A zero padded station code, or undefined where the field is all zeros. */
function station(field: string): string | undefined {
	if (!DIGITS.test(field) || /^0+$/.test(field)) return undefined;
	return stripZeros(field);
}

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
function parseBlockB(b: string): Omit<RenfeTicket, 'variant'> | null {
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

	if (isShortForm(s)) return { variant: 'qr', ...parseBlockB(s)! };

	const core = s.replace(/~+$/, '');
	const date = isLongForm(s) ? toIsoDate(s.slice(23, 33)) : null;
	if (!date) throw new Error('not a Renfe barcode');
	const block = parseBlockB(s.slice(100, 156));

	const signature = trailingSignature(core);

	return {
		variant: 'aztec',
		ticketNumber: s.slice(0, 13),
		companyCode: stripZeros(s.slice(13, 18)),
		trainNumber: stripZeros(s.slice(18, 23)),
		departureDate: date,
		departureTime: s.slice(33, 38),
		originCode: station(s.slice(38, 45)),
		destinationCode: station(s.slice(45, 52)),
		coach: stripZeros(s.slice(52, 55)),
		seat: s.slice(55, 58).trim(),
		bookingReference: block?.bookingReference ?? '',
		combinadoCercanias: block?.combinadoCercanias ?? '',
		signature
	};
}

/**
 * The base64 signature sits at the end, separated from the payload by a long
 * run of "0" padding. Scan back for that run rather than pattern matching,
 * since base64 and the padding share an alphabet.
 */
function trailingSignature(core: string): string | undefined {
	let zeros = 0;
	for (let i = core.length - 1; i >= 0; i--) {
		if (core[i] === '0') {
			zeros++;
			if (zeros >= 16) {
				const signature = core.slice(i + zeros);
				return signature.length >= 16 ? signature : undefined;
			}
		} else {
			zeros = 0;
		}
	}
	return undefined;
}
