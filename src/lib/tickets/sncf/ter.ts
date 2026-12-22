// SPDX-FileCopyrightText: 2026 ave
// SPDX-License-Identifier: MIT OR EUPL-1.2

/**
 * SNCF TER tickets and zone passes: a 686 byte Aztec, which some regions
 * issue where others issue DOSIPAS. A 256 byte signature comes first, after
 * the constant `2200`, and the rest is fixed width ISO-8859-1 text.
 *
 * No specification is published. The layout is read from two descriptions of
 * it, and the parser here is written from them rather than ported:
 *
 *   https://github.com/NeoRail/train-barcode-kaitai-spec (sncf/sncf-ter.ksy, CC0)
 *   https://community.kde.org/KDE_PIM/KItinerary/SNCF_Barcodes, which calls
 *   them Secutix tickets
 *
 * The stations are SNCF's own ids. Benerail's have the same shape and leave
 * out most of the stations only regional trains call at.
 */
import { isLatin1Text, latin1, startsWith } from '../bytes.ts';
import { calendarDate } from '../dates.ts';
import { unidentifiedChars, type Range, type UnidentifiedField } from '../unidentified.ts';

export interface SncfTerTraveller {
	/** As written, "ADULTE" or "ENFANT". */
	type: string;
	count: number;
}

export interface SncfTerTicket {
	/** UIC company code. */
	issuerRics: number | null;
	ticketNumber: string;
	/** SNCF station ids. Null on a zone pass. */
	originCode: string | null;
	destinationCode: string | null;
	viaCode: string | null;
	/** The area of a zone pass. */
	zone: string | null;
	/** "S" for a ticket, "A" for a pass. */
	ticketType: string;
	/** ISO dates and local date-times, null where the field holds none. */
	travelDate: string | null;
	validFrom: string | null;
	validUntil: string | null;
	issuedAt: string | null;
	travelClass: string;
	tariffCode: string | null;
	/** Cut off at 20 characters by the issuer. */
	productName: string | null;
	surname: string;
	forename: string;
	dateOfBirth: string | null;
	travellers: SncfTerTraveller[];
	priceCents: number | null;
	freeText: string | null;
	unidentified: UnidentifiedField[];
}

const LENGTH = 686;
/** Where the signature ends and the text starts. */
const TEXT = 260;

const UNIDENTIFIED: readonly Range[] = [
	[260, 264, 'The constant 00T and a digit, 1 on the tickets and 5 on the zone pass described so far.'],
	[462, 474, 'Zeros on every ticket described so far.']
];

export function isSncfTer(data: Uint8Array): boolean {
	return (
		data.length === LENGTH &&
		startsWith(data, '2200') &&
		startsWith(data.subarray(TEXT), '00T') &&
		isLatin1Text(data.subarray(TEXT))
	);
}

/** ddMMyyyy, with HHmm after it where the field has a time. */
function dateTime(value: string): string | null {
	const m = value.match(/^(\d{2})(\d{2})(\d{4})(?:([01]\d|2[0-3])([0-5]\d))?$/);
	if (!m) return null;
	const date = calendarDate(+m[3], +m[2], +m[1]);
	return date && m[4] ? `${date}T${m[4]}:${m[5]}` : date;
}

const number = (value: string) => (/^\d+$/.test(value) ? Number(value) : null);

export function parseSncfTer(data: Uint8Array): SncfTerTicket {
	if (!isSncfTer(data)) throw new Error('not an SNCF TER barcode');
	const s = latin1(data);
	const text = (start: number, end: number) => s.slice(start, end).trim();

	const travellers = [422, 434].flatMap((at) => {
		const type = text(at, at + 10);
		const count = number(s.slice(at + 10, at + 12));
		return type && count ? [{ type, count }] : [];
	});

	return {
		issuerRics: number(s.slice(264, 268)),
		ticketNumber: text(268, 277),
		originCode: text(277, 282) || null,
		destinationCode: text(282, 287) || null,
		viaCode: text(287, 292) || null,
		zone: text(292, 342) || null,
		ticketType: s[342],
		travelDate: dateTime(s.slice(343, 351)),
		travelClass: s[351],
		tariffCode: text(352, 356) || null,
		productName: text(356, 376) || null,
		surname: text(376, 395),
		forename: text(395, 414),
		dateOfBirth: dateTime(s.slice(414, 422)),
		travellers,
		validFrom: dateTime(s.slice(446, 454)),
		validUntil: dateTime(s.slice(454, 462)),
		issuedAt: dateTime(s.slice(474, 486)),
		priceCents: number(s.slice(486, 496)),
		freeText: text(496, LENGTH) || null,
		unidentified: unidentifiedChars(s, UNIDENTIFIED)
	};
}
