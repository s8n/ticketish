// SPDX-FileCopyrightText: 2026 ave
// SPDX-License-Identifier: MIT OR EUPL-1.2

/**
 * The older České dráhy ticket barcode, magic `#CD01`.
 *
 * A fixed 63 bytes: the five character magic, then a little-endian binary
 * body. It predates ČD moving to SSB, and no specification for it is
 * published anywhere, zuegli included.
 *
 * The dates are OLE automation dates: an IEEE 754 double counting days since
 * 1899-12-30, which is what Delphi's TDateTime is and what a Windows point of
 * sale of that era would have written. The integers are unsigned.
 *
 *   offset  9  u32     sale counter, printed by the issuing stamp or as UPOK
 *   offset 13  u32     ticket number, printed as *0000-000
 *   offset 17  double  issued, to the minute
 *   offset 25  u32     issuing station, a UIC code
 *   offset 30  u16     point of sale, printed as POP where printed at all
 *   offset 34  double  validity start, always midnight on the samples
 *   offset 42  double  validity end, midnight or 06:00 the next day
 *   offset 50  u32     from station, a UIC code
 *   offset 54  u32     to station, a UIC code
 *
 * Each was checked against printed ticket faces, three of them, which all
 * agree. The distance and fare the faces print are not at any offset or
 * width, and the bytes left over are listed as unidentified.
 */
import { startsWith } from '../bytes.ts';
import { isoDate, pad } from '../dates.ts';
import { unidentifiedBytes, type Range, type UnidentifiedField } from '../unidentified.ts';

/** The whole record, magic included. */
const LENGTH = 63;

const MAGIC = '#CD01';

/** Days between the OLE epoch (1899-12-30) and the Unix one. */
const OLE_EPOCH_DAYS = 25569;

export interface CdLegacyTicket {
	/** Local time as printed, since the record carries no zone. */
	issued: string | null;
	validFrom: string | null;
	validUntil: string | null;
	/** UIC codes, zero where there is none. */
	fromStation: number;
	toStation: number;
	issuingStation: number;
	/** As the face prints it, *0000-000. */
	ticketNumber: string;
	saleCounter: number;
	pointOfSale: number;
	unidentified: UnidentifiedField[];
}

/** The bytes no field reads, with what the tickets seen had there. */
export const UNIDENTIFIED: readonly Range[] = [
	[5, 9, 'Different on every ticket seen.'],
	[
		29,
		30,
		'One value on the single tickets seen and another on a return, which differs from it ' +
			'in bit 2 (value 4), so that bit may mark a return.'
	],
	[32, 34, 'The second byte zero on every ticket seen, the first not.'],
	[58, 63, 'The same on every ticket seen: a one, then zeroes.']
];

/**
 * An OLE automation date as a local ISO string. The record has no time zone,
 * and the face prints Czech local time, so nothing is converted: the value is
 * read as the wall clock it was written as.
 */
function oleDate(view: DataView, at: number): string | null {
	const days = view.getFloat64(at, true);
	if (!Number.isFinite(days) || days < 36526 || days > 55153) return null; // 2000 to 2051
	const ms = Math.round((days - OLE_EPOCH_DAYS) * 86400000);
	const d = new Date(ms);
	return `${isoDate(d)}T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

const view = (data: Uint8Array) => new DataView(data.buffer, data.byteOffset, data.byteLength);

export function isCdLegacy(data: Uint8Array): boolean {
	if (data.length !== LENGTH) return false;
	if (!startsWith(data, MAGIC)) return false;
	// the issuing stamp has to be a date, which is what tells this apart from
	// anything else that might open with the same five bytes
	return oleDate(view(data), 17) !== null;
}

export function parseCdLegacy(data: Uint8Array): CdLegacyTicket {
	if (!isCdLegacy(data)) throw new Error('not a #CD01 ticket');
	const v = view(data);
	const u32 = (at: number) => v.getUint32(at, true);
	const ticket = String(u32(13)).padStart(7, '0');
	return {
		issued: oleDate(v, 17),
		validFrom: oleDate(v, 34),
		validUntil: oleDate(v, 42),
		fromStation: u32(50),
		toStation: u32(54),
		issuingStation: u32(25),
		ticketNumber: `*${ticket.slice(0, -3)}-${ticket.slice(-3)}`,
		saleCounter: u32(9),
		pointOfSale: v.getUint16(30, true),
		unidentified: unidentifiedBytes(data, UNIDENTIFIED)
	};
}
