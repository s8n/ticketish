// SPDX-FileCopyrightText: 2026 ave
// SPDX-License-Identifier: EUPL-1.2
// Ported from zuegli (EUPL-1.2), so it cannot also be offered under MIT.

/**
 * SSB1: the 107-byte bit-packed barcode used by VR (Finland) among others.
 * Layout ported from zuegli's main/ssb1 (EUPL-1.2).
 *
 * Dates are stored as a day of the year with no year, and nothing else in the
 * record says which year, so they are kept as a month and day.
 */
import { Bits } from '../bits.ts';
import { timeOfDay, yearlessDay, type YearlessDay } from '../dates.ts';
import { unidentifiedBits, type Range, type UnidentifiedField } from '../unidentified.ts';

export interface Ssb1Ticket {
	version: number;
	issuerRics: number;
	/**
	 * Appendix B's RCT type indicator: a bi-segment ticket rather than a
	 * single segment one.
	 */
	biSegment: boolean;
	/** Ticket a of b, where the ticket is one of several; null where blank. */
	numberOfTickets: { index: number; total: number } | null;
	numAdults: number;
	numChildren: number;
	/** Days of the year, with no year to place them in. */
	validFrom: YearlessDay | null;
	validUntil: YearlessDay | null;
	frequentTravelerId: number | null;
	corporateTravelerId: number | null;
	departureStation: string;
	arrivalStation: string;
	/** HH:MM, in 30 minute slots */
	departureTime: string | null;
	trainNumber: number;
	reservationReference: number;
	travelClass: string;
	coachNumber: number;
	seat: string;
	overbooked: boolean;
	pnr: string;
	/** 1 to 9; see SSB1_TICKET_TYPES. */
	ticketType: number;
	specimen: boolean;
	unidentified: UnidentifiedField[];
}

/**
 * The bits after the specimen flag, up to where the seal is taken to start.
 * Appendix B puts via stations and a carrier contract reference here, and
 * VR's tickets do not fit that layout.
 */
export const UNIDENTIFIED: readonly Range[] = [
	[
		307,
		536,
		'Not laid out as Appendix B has it. Zero for the first 20 bits and then six ones on the ' +
			'tickets seen, and varying after that. The end assumes a 40 byte DSA seal closes the ' +
			'barcode, so if the seal is longer the tail of this belongs to it.'
	]
];

/** Where a station is a number, the bits after it that the name would fill. */
const DEPARTURE_PADDING: Range = [126, 136, 'Padding after a numeric departure station, zero by Appendix B.'];
const ARRIVAL_PADDING: Range = [157, 167, 'Padding after a numeric arrival station, zero by Appendix B.'];

/** Appendix B's ticket types, as the two letter codes it gives them. */
export const SSB1_TICKET_TYPES: Record<number, string> = {
	1: 'IV',
	2: 'IR',
	3: 'BP',
	4: 'IQ',
	5: 'IM',
	6: 'IO',
	7: 'IP',
	8: 'IK',
	9: 'IT'
};

/**
 * Appendix B packs "ticket a of b" into one number, b(b - 1)/2 + a with a no
 * more than b, and 0 for blank. This walks it back the way the appendix does.
 */
function ticketOfTickets(num: number): { index: number; total: number } | null {
	if (!num) return null;
	let b = 0;
	while (num - b > 1) {
		b++;
		num -= b;
	}
	return { index: num, total: b + 1 };
}

export function isSsb1(data: Uint8Array): boolean {
	if (data.length !== 107) return false;
	const version = (data[0] >> 4) & 0x0f;
	return version === 1 || version === 2;
}

export function parseSsb1(data: Uint8Array): Ssb1Ticket {
	if (!isSsb1(data)) throw new Error('not an SSB1 barcode');
	const d = new Bits(data);

	// A VR station code can have an Ä in it, which VR writes as 63. Appendix B
	// has a question mark there, and no station code has one of those.
	const stationOrName = (flagBit: number, numStart: number, numEnd: number, nameEnd: number) =>
		d.bool(flagBit)
			? String(d.int(numStart, numEnd))
			: d.strAlpha(numStart, nameEnd).replaceAll('?', 'Ä').trim();

	const slot = d.int(167, 173);
	const individual = d.bool(57);

	return {
		version: d.int(0, 4),
		issuerRics: d.int(4, 18),
		biSegment: d.bool(18),
		numberOfTickets: ticketOfTickets(d.int(19, 25)),
		numAdults: d.int(25, 32),
		numChildren: d.int(32, 39),
		validFrom: yearlessDay(d.int(39, 48)),
		validUntil: yearlessDay(d.int(48, 57)),
		frequentTravelerId: individual ? d.int(58, 105) : null,
		corporateTravelerId: individual ? null : d.int(58, 105),
		departureStation: stationOrName(105, 106, 126, 136),
		arrivalStation: stationOrName(136, 137, 157, 167),
		departureTime: slot ? timeOfDay((slot - 1) * 30) : null,
		trainNumber: d.int(173, 190),
		reservationReference: d.int(190, 230),
		travelClass: d.strAlpha(230, 236).replace(/[?\s]/g, ''),
		coachNumber: d.int(236, 246),
		seat: `${d.int(246, 253)}${d.strAlpha(253, 259).trim()}`.replace(/^0+$/, ''),
		overbooked: d.bool(259),
		pnr: d.strAlpha(260, 302).trim(),
		ticketType: d.int(302, 306),
		specimen: !d.bool(306),
		unidentified: unidentifiedBits(d, [
			...UNIDENTIFIED,
			...(d.bool(105) ? [DEPARTURE_PADDING] : []),
			...(d.bool(136) ? [ARRIVAL_PADDING] : [])
		])
	};
}
