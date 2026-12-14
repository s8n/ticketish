// SPDX-FileCopyrightText: 2026 ave
// SPDX-License-Identifier: MIT OR EUPL-1.2

/**
 * TCDD (Turkish State Railways) e-ticket barcodes.
 *
 * A "$"-delimited ASCII record. Two layouts exist:
 *
 *   TCDD_B$6$3$0$<ticket>$<pnr>$<departure>$...    older tickets
 *   $TCDD_B$tcddprod$<ticket>$<pnr>$<departure>$... newer ones, note the
 *                                                  leading separator
 *
 * They share almost nothing beyond the magic, so the fields are read per
 * layout. Meanings were established by comparing barcodes against their
 * printed tickets; fields that could not be placed are listed as
 * unidentified, counted from the magic as field 0, rather than guessed at.
 *
 * The two layouts also number stations differently: the older one uses the
 * 9 digit ids of the retired api-yebsp backend, the newer one the small ids
 * of the current one. See stations.ts.
 */
import { ascii, isPrintableAscii } from '../bytes.ts';
import { calendarDate, isoInstant } from '../dates.ts';
import { unidentifiedFields, type UnidentifiedField } from '../unidentified.ts';

export type TcddVariant = 'classic' | 'tcddprod';

export interface TcddTicket {
	variant: TcddVariant;
	ticketNumber: string;
	/** The PNR as the record carries it. */
	pnr: string;
	/**
	 * The PNR as the ticket prints it. The newer layout leaves off the "S"
	 * the older one and every printed ticket start with.
	 */
	printedPnr: string;
	/** ISO local departure date-time; the newer layout may zero the time. */
	departure: string | null;
	/** ISO local purchase date-time, older layout only. */
	purchased: string | null;
	/**
	 * ISO instant of the booking, newer layout only. It is read as UTC
	 * because that is the reading which, on the newer layout's tickets seen,
	 * puts it a few minutes before the transaction time the ticket prints,
	 * so it is taken to be the booking rather than the purchase.
	 */
	booked: string | null;
	trainNumber: string;
	originCode: string;
	destinationCode: string;
	coach: string;
	seat: string;
	price: string | null;
	fullPrice: string | null;
	/** SHA-1 style integrity hash at the end of the record */
	checksum: string | null;
	/** The fields no other one reads, counted from the magic as field 0. */
	unidentified: UnidentifiedField[];
}

const SAME = 'the same on every ticket seen';

/** The older layout's unplaced fields, from the magic. */
const CLASSIC_UNIDENTIFIED: readonly (readonly [number, string])[] = [
	[1, `One digit, ${SAME}. With the next two, possibly a format version.`],
	[2, `One digit, ${SAME}.`],
	[3, `One digit, ${SAME}.`],
	[
		7,
		'Eleven digits, different on every ticket seen. What it numbers is not known; a customer number is one possibility.'
	],
	[8, `Five digits, ${SAME}.`],
	[9, `One digit, ${SAME}.`],
	[10, `One digit, ${SAME}.`],
	[14, 'Eleven digits, different on every ticket seen, though they start alike.'],
	[17, `One digit, ${SAME}.`],
	[21, `The text "null" on every ticket seen.`],
	[22, `The text "null" on every ticket seen.`],
	[23, `A zero on every ticket seen.`],
	[24, 'Empty on every ticket seen.'],
	[25, 'A number that differs between tickets and seems to follow the tariff.']
];

/**
 * The newer layout's, from the magic. Whether a field changes from ticket to
 * ticket is not known yet, so the hints say only what it held.
 */
const TCDDPROD_UNIDENTIFIED: readonly (readonly [number, string])[] = [
	[5, 'Five digits on the tickets seen.'],
	[6, 'Two capital letters on the tickets seen.'],
	[7, 'One digit on the tickets seen.'],
	[11, 'One digit on the tickets seen.'],
	[
		12,
		'One digit, one less than the printed car on the tickets seen, so it may be a zero-based car index.'
	],
	[16, 'Six digits on the tickets seen.'],
	[
		17,
		"Two digits on the tickets seen. The older layout's field 25, which seems to follow the tariff, holds a number like it."
	]
];

/**
 * yyyymmddHHMMSS or yyyymmddHHMM to an ISO local string. `zeroIsNoTime` is
 * for the one field that writes a zeroed time to mean it has none, the newer
 * layout's departure; anywhere else 00:00 is a time like any other.
 */
function toIso(value: string, zeroIsNoTime = false): string | null {
	const m = value.match(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})?$/);
	if (!m) return null;
	const date = calendarDate(+m[1], +m[2], +m[3]);
	if (date === null || +m[4] > 23 || +m[5] > 59) return null;
	const zeroed = m[4] === '00' && m[5] === '00' && (m[6] ?? '00') === '00';
	const time = zeroIsNoTime && zeroed ? '' : `T${m[4]}:${m[5]}`;
	return `${date}${time}`;
}

/** yyyymmddHHMMSS in UTC to an ISO instant. */
function toInstant(value: string): string | null {
	const m = value.match(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/);
	if (!m || calendarDate(+m[1], +m[2], +m[3]) === null) return null;
	if (+m[4] > 23 || +m[5] > 59 || +m[6] > 59) return null;
	return isoInstant(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]));
}

const money = (v: string | undefined) => (v && /^\d+(\.\d+)?$/.test(v) ? v : null);

/** Both layouts print the train as "<number>-<DDMMYYYY>". */
const trainOf = (value: string | undefined) => (value ?? '').split('-')[0] ?? '';

/** The record's fields, or null when it is not a TCDD record at all. */
function fieldsOf(data: Uint8Array): string[] | null {
	if (data.length < 20 || !isPrintableAscii(data)) return null;
	const fields = ascii(data).split('$');
	// the newer layout opens with the separator, so the magic can be second
	const magic = fields[0].startsWith('TCDD_') || fields[1]?.startsWith('TCDD_') === true;
	return magic ? fields : null;
}

export const isTcdd = (data: Uint8Array) => fieldsOf(data) !== null;

export function parseTcdd(data: Uint8Array): TcddTicket {
	const fields = fieldsOf(data);
	if (!fields) throw new Error('not a TCDD record');
	const magic = fields[0].startsWith('TCDD_') ? 0 : 1;
	/** Field `i` counted from the magic, which the newer layout puts second. */
	const field = (i: number) => fields[magic + i] ?? '';
	const last = fields[fields.length - 1];
	const checksum = /^[0-9a-f]{40}$/.test(last) ? last : null;

	// "tcddprod" in the slot the older layout uses for a version digit
	const variant: TcddVariant = /^\d+$/.test(field(1)) ? 'classic' : 'tcddprod';

	if (variant === 'classic') {
		if (fields.length < 21) throw new Error('truncated TCDD record');
		return {
			variant,
			ticketNumber: field(4),
			pnr: field(5),
			printedPnr: field(5),
			departure: toIso(field(6)),
			purchased: toIso(field(20)),
			booked: null,
			trainNumber: trainOf(field(11)),
			originCode: field(12),
			destinationCode: field(13),
			coach: field(15),
			seat: field(16),
			price: money(field(18)),
			fullPrice: money(field(19)),
			checksum,
			unidentified: unidentifiedFields(fields.slice(magic), CLASSIC_UNIDENTIFIED)
		};
	}

	if (fields.length < 18) throw new Error('truncated TCDD record');
	return {
		variant,
		ticketNumber: field(2),
		pnr: field(3),
		printedPnr: field(3) ? `S${field(3)}` : '',
		departure: toIso(field(4), true),
		purchased: null,
		booked: toInstant(field(15)),
		// the train and its date share a field, as on the printed ticket
		trainNumber: trainOf(field(8)),
		// station ids in the current backend's numbering, not the 9 digit ids
		// the older layout uses
		originCode: field(9),
		destinationCode: field(10),
		// field 12 is one less than the printed car on the tickets seen, which
		// is not yet enough to read it as the car
		coach: '',
		seat: field(13),
		price: money(field(14)),
		fullPrice: null,
		checksum,
		unidentified: unidentifiedFields(fields.slice(magic), TCDDPROD_UNIDENTIFIED)
	};
}
