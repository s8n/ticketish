// SPDX-FileCopyrightText: 2026 ave
// SPDX-License-Identifier: EUPL-1.2
// Ported from zuegli (EUPL-1.2), so it cannot also be offered under MIT.

/**
 * SNCF e-billet barcodes: a 131 character fixed-width record opening with
 * `i`, a medium character and `CV`, carried in an Aztec code on TGV INOUI /
 * sncf-connect tickets.
 *
 * The first 23 characters are laid out the way an ELB record's are (see
 * elb/elb.ts): a format letter, a character in the pectab's place, the two
 * character ticket code, the PNR, the ticket number, then the specimen flag,
 * the barcode version and the sequence. After that the two part ways, with a
 * different length and a different field order. This one names the
 * passenger and carries a date of birth, and notably has no coach or seat,
 * which ELB does have. All three sample tickets print a coach and place
 * on their face while encoding neither.
 *
 * No specification is published. The layout is a port of zuegli's
 * `main/sncf/data.py` (EUPL-1.2), whose offsets were re-checked against the
 * printed face of the tickets they came from: the dossier, e-billet number,
 * customer reference, both station mnemonics, train, travel date, passenger
 * name, class and tariff code all match what is printed. One of the specimens
 * prints the tariff code in the page margin ("PN00 - KM0512"), which is what
 * tied that field down.
 *
 * Two independent reverse engineerings agree with it field for field, and
 * settled the last two unknowns:
 *
 *   https://trainticket.wiki/ticket-standards/domestic-standards/france/
 *   https://github.com/NeoRail/train-barcode-kaitai-spec (sncf/sncf.ksy, MIT)
 *
 * From those: the record is ISO-8859-1 rather than ASCII, so an accented
 * passenger name decodes rather than failing the record; the four characters
 * at offset 19 are a specimen flag, the barcode version and the ticket
 * sequence, the same four fields ELB has at the same offset.
 *
 * The stations are five character mnemonics, and which space they come from
 * is not settled. The kaitai spec calls them SNCF station ids, and
 * trainticket.wiki's France page says SNCF's codes are not Benerail's. The
 * view names them from the Benerail table that ELB uses, which agrees with
 * SNCF's own ids on the main stations but not on every code, so a name it
 * gives for a smaller station may be the wrong one.
 *
 * The return leg block is still blank or zero on every sample seen
 * here, so it is read as zuegli reads it but has never been observed
 * populated.
 */
import { isLatin1Text, latin1 } from '../bytes.ts';
import { meaningful, unpad } from '../format.ts';
import { calendarDate } from '../dates.ts';

export interface SncfReturnLeg {
	travelClass: string;
	originCode: string;
	destinationCode: string;
	trainNumber: string;
}

export interface SncfETicket {
	/**
	 * Offset 1, what the ticket was printed on or by, per the kaitai spec:
	 * "0" self printed or on a phone, "1" a kiosk, "E" a counter.
	 */
	medium: string;
	mediumLabel: string | null;
	/** Booking reference, printed as "Dossier voyage". */
	pnr: string;
	/** Printed as "N° e-billet". */
	ticketNumber: string;
	/** ISO date. Printed nowhere on the ticket, so the meaning follows zuegli. */
	dateOfBirth: string | null;
	/** Printed as "Référence client", leading zeros included. */
	customerReference: string | null;
	surname: string;
	forename: string;
	/** Five character station mnemonic, e.g. FRPLY for Paris Gare de Lyon. */
	originCode: string;
	destinationCode: string;
	/** Leading zeros stripped: the field is five digits, "06601" for train 6601. */
	trainNumber: string;
	/** The record holds a day and month only. There is no year in it. */
	travelDate: { day: number; month: number } | null;
	/** "1" or "2" on the samples seen. */
	travelClass: string;
	/** Four character tariff code, e.g. "PN00". */
	tariffCode: string | null;
	/** Never seen populated; null unless the block carries something. */
	returnLeg: SncfReturnLeg | null;
	/** The kaitai spec reads 0 as a specimen and 1 as a production ticket. */
	specimen: boolean;
	/** Which layout the record uses, as one character. */
	barcodeVersion: string;
	/** Ticket x of y, from the two digit sequence field. */
	ticketInSequence: number | null;
	ticketsInSequence: number | null;
}

/** The record is a fixed 131 characters; zuegli rejects any other length. */
const LENGTH = 131;

// isLatin1Text keeps C1 out, so this is the accented names and nothing else
const decode = latin1;

export function isSncfETicket(data: Uint8Array): boolean {
	if (data.length !== LENGTH) return false;
	if (!isLatin1Text(data)) return false;
	return /^i[0-9A-Z]CV/.test(decode(data));
}

/** Offset 1, as the kaitai spec's `ticket_medium` names it. */
const MEDIUM: Record<string, string> = {
	'0': 'Printed at home or shown on a phone',
	'1': 'Printed at a kiosk',
	E: 'Printed at a counter'
};


const digit = (value: string) => (/^\d$/.test(value) ? Number(value) : null);

function parseDob(value: string): string | null {
	const m = value.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
	if (!m) return null;
	const [, day, month, year] = m;
	return calendarDate(+year, +month, +day);
}

function parseTravelDate(value: string): { day: number; month: number } | null {
	const m = value.match(/^(\d{2})\/(\d{2})$/);
	if (!m) return null;
	const day = Number(m[1]);
	const month = Number(m[2]);
	// no year to check against, so a leap one: 29/02 is a day, 30/02 is not
	if (calendarDate(2000, month, day) === null) return null;
	return { day, month };
}

export function parseSncfETicket(data: Uint8Array): SncfETicket {
	if (!isSncfETicket(data)) throw new Error('not an SNCF e-billet record');
	const s = decode(data);

	const returnBlock = s.slice(115, 131);
	const returnLeg: SncfReturnLeg | null = meaningful(returnBlock)
		? {
				travelClass: s.slice(115, 116),
				originCode: s.slice(116, 121).trim(),
				destinationCode: s.slice(121, 126).trim(),
				trainNumber: unpad(s.slice(126, 131))
			}
		: null;

	return {
		medium: s[1],
		mediumLabel: MEDIUM[s[1]] ?? null,
		pnr: s.slice(4, 10),
		ticketNumber: s.slice(10, 19),
		dateOfBirth: parseDob(s.slice(23, 33)),
		customerReference: meaningful(s.slice(53, 72)),
		surname: s.slice(72, 91).trim(),
		forename: s.slice(91, 110).trim(),
		originCode: s.slice(33, 38),
		destinationCode: s.slice(38, 43),
		trainNumber: unpad(s.slice(43, 48)),
		travelDate: parseTravelDate(s.slice(48, 53)),
		travelClass: s.slice(110, 111),
		tariffCode: s.slice(111, 115).trim() || null,
		returnLeg,
		specimen: s[19] === '0',
		barcodeVersion: s[20],
		ticketInSequence: digit(s[21]),
		ticketsInSequence: digit(s[22])
	};
}
