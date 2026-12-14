// SPDX-FileCopyrightText: 2026 ave
// SPDX-License-Identifier: MIT OR EUPL-1.2

/**
 * Trenitalia barcodes.
 *
 * A 67-byte bit-packed payload that opens with an SSB-style header (version,
 * RICS 83, key id, ticket type 16) but whose body follows no published
 * specification. The offsets below were established by diffing real
 * barcodes against their printed tickets, covering high-speed, regional and
 * open regional fares bought at counters and in the app, so every field is
 * confirmed by tickets that disagree on its value.
 *
 * Note the seat: the number is a 6-bit integer and the coach letter a 6-bit
 * character from the same alphabet, so seat 21D stores 21 rather than the
 * digits "2" and "1". Coach and seat are only a place where the service code
 * is one that has seats: on the others the same bits hold values that do not
 * name one, the same value wherever the code is the same, so the parser reads
 * no place there.
 *
 * The origin and destination are UIC location codes, 24 bits each, with
 * seven bits between them that are not identified. Every code seen so far
 * had a zero top bit, so whether the fields start there or one bit later is
 * settled by width rather than by data: 23 bits stops short of 8388608, and
 * the codes for the Netherlands, Belgium, Luxembourg, France and Switzerland
 * are all above it, which a carrier that sells through to Paris and Zürich
 * needs.
 *
 * The code printed as CP is six 6-bit alphanumerics, the alphabet the PNR
 * uses, at bits 367 to 403. Bit 408 is set exactly where a ticket has no PNR
 * and no CP, which is what the parser calls unreserved.
 *
 * The CartaFRECCIA loyalty number sits in the 32 bits before bit 109,
 * filled on the ticket of the passenger whose card the booking was made with
 * and zero on everyone else's. Bit 109 itself is set on every ticket seen.
 *
 * The six bits at 240 look like a service code: 25 on national long-distance
 * tickets, Frecciarossa and Intercity alike and whatever the class, 34 on
 * reserved regional and Leonardo Express tickets, and 0 wherever there is no
 * reservation. The names for those are a reading of the tickets seen and are
 * labelled as unconfirmed.
 *
 * The time is only a half hour slot, in the six bits between the destination
 * and the train number: 1 is 00:00 to 00:29, 2 is 00:30 to 00:59, and so on,
 * with 0 left for none. On reserved tickets it is the departure. On
 * unreserved ones it is the time of issue: an open regional ticket, which
 * has no departure to give, carries the slot it was sold in. The minute
 * printed is not stored anywhere, so the slot is all there is to show.
 *
 * The travel day is a day of the year and nothing else: no field holds the
 * year, in any form, across tickets from several years. So the date is
 * given without one, and from 1 March on as two days, since a leap year puts
 * the same day of the year one day earlier.
 *
 * Tickets sold at a counter or machine carry the sales point printed beneath
 * the price: a 16-bit office code at bit 501 and a 10-bit terminal number
 * after it, both zero on tickets from the app.
 */
import { Bits } from '../bits.ts';
import { dayOfYearDate } from '../dates.ts';

/**
 * A six character 6-bit alphanumeric code, which is how the PNR and the CP
 * are both stored. A ticket without a reservation fills the
 * field with zeros, which reads as no PNR; a real one uses the full width, and
 * any zeros at its end are part of it.
 */
function pnr(d: Bits, start: number): string {
	const value = d.strAlpha(start, start + 36).trim();
	return /^0*$/.test(value) ? '' : value;
}

export interface TrenitaliaTicket {
	version: number;
	issuerRics: number;
	ticketType: number;
	/**
	 * The travel day as it falls in a common year and in a leap year. The
	 * payload has no year, so the two cannot be told apart; they are the same
	 * day before 1 March. `common` is null for day 366.
	 */
	travelDay: { common: MonthDay | null; leap: MonthDay } | null;
	dayOfYear: number;
	/**
	 * A half hour as HH:MM, or null where unset: the departure on a reserved
	 * ticket and the time of issue on an unreserved one.
	 */
	timeWindow: { from: string; to: string } | null;
	/** No PNR and no CP: an open or unreserved fare. */
	unreserved: boolean;
	trainNumber: number;
	/** UIC location code, or null where the field holds none. */
	originStation: number | null;
	destinationStation: number | null;
	/** The CartaFRECCIA number the booking was made with, or null. */
	cartaFreccia: number | null;
	/** Unconfirmed service code, or null where the field is zero. */
	serviceCode: number | null;
	/** 0 on tickets without a seat, e.g. regional fares. */
	coach: number;
	seat: string;
	pnr: string;
	/** The code printed as CP, empty where the field is zero. */
	cp: string;
	/**
	 * The ticket's own number, one per passenger. Printed as N° on paper,
	 * Codice Biglietto or Numero Titolo on app and PDF tickets, and Carnet
	 * Code on pass reservations.
	 */
	ticketNumber: number;
	/** The office and terminal a counter ticket was sold at, or null for the app. */
	salesPoint: { office: number; terminal: number } | null;
	/** Every bit no field above reads, in ranges, with what is known of each. */
	unidentified: UnidentifiedField[];
}

export interface MonthDay {
	/** 1 to 12. */
	month: number;
	day: number;
}

export interface UnidentifiedField {
	start: number;
	/** Exclusive. */
	end: number;
	/** The bits as 0s and 1s, most significant first. */
	bits: string;
	/** The bits as one unsigned number, where they fit in 32. */
	value: number | null;
	/** What is known of the range from the tickets read so far. */
	hint: string;
}

/**
 * The ranges no field reads. Together with the fields they cover the
 * payload exactly once, which a test checks, so a bit cannot fall out of
 * both. The hints describe what the tickets read so far had there.
 */
export const UNIDENTIFIED: readonly Range[] = [
	[18, 22, 'Where SSB puts the signature key id. Zero on every ticket seen.'],
	[27, 43, 'The same on every ticket seen.'],
	[
		52,
		61,
		'A day of the year: the travel day plus 3 on national tickets (Frecciarossa and Intercity, whatever the fare), the travel day itself on regional and Leonardo Express ones.'
	],
	[61, 77, 'Zero on every ticket seen.'],
	[109, 110, 'Set on every ticket seen.'],
	[110, 116, 'Zero on every ticket seen.'],
	[140, 147, 'The same on every ticket seen.'],
	[194, 240, 'Zero on every ticket seen.'],
	[250, 251, 'Set where the service code is 34, clear elsewhere.'],
	[263, 270, 'Zero on every ticket seen.'],
	[306, 343, 'Zero on every ticket seen.'],
	[343, 355, 'Filled where the ticket has a CP, with the same value on every one seen.'],
	[355, 367, 'Zero on every ticket seen.'],
	[403, 408, 'Zero on every ticket seen.'],
	[409, 412, 'Zero on every ticket seen.'],
	[412, 468, 'The same on every ticket seen.'],
	[500, 501, 'Zero on every ticket seen.'],
	[
		527,
		536,
		'A day of the year, equal to the travel day on every ticket seen. Not the day of purchase: a ticket bought days ahead carries its travel day here too.'
	]
];

/** Where coach and seat are not a place, their bits join the list. */
const PLACE_BITS: readonly Range[] = [
	[246, 250, 'The coach where the service code has seats. The same value wherever the code is the same.'],
	[251, 263, 'The seat where the service code has seats. The same value wherever the code is the same.']
];

type Range = readonly [start: number, end: number, hint: string];

function unidentified(d: Bits): UnidentifiedField[] {
	const ranges = hasPlace(d) ? UNIDENTIFIED : [...UNIDENTIFIED, ...PLACE_BITS];
	return [...ranges]
		.sort((x, y) => x[0] - y[0])
		.map(([start, end, hint]) => {
			let bits = '';
			for (let i = start; i < end; i++) bits += d.bit(i);
			return { start, end, bits, value: end - start <= 32 ? d.int(start, end) : null, hint };
		});
}

/**
 * The service codes whose tickets name a seat. Every other code seen fills
 * the coach and seat bits with something else, so a code not listed here
 * shows no place rather than a wrong one.
 */
export const SEATED_SERVICES: ReadonlySet<number> = new Set([25]);

const hasPlace = (d: Bits): boolean => SEATED_SERVICES.has(d.int(240, 246));

function seatOf(d: Bits): string {
	if (!hasPlace(d)) return '';
	const number = d.int(251, 257);
	if (!number) return '';
	return `${number}${d.strAlpha(257, 263).trim().replace(/^0$/, '')}`;
}

/**
 * A UIC location code is seven digits. Anything else, a zero above all, is
 * shown as no station rather than as a number that names nothing.
 */
function station(d: Bits, start: number): number | null {
	const code = d.int(start, start + 24);
	return code >= 1000000 && code <= 9999999 ? code : null;
}

const hhmm = (minutes: number): string =>
	`${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

/** Slot n covers the half hour starting (n - 1) * 30 minutes after midnight. */
function timeWindow(d: Bits): { from: string; to: string } | null {
	const slot = d.int(171, 177);
	if (slot < 1 || slot > 48) return null;
	const start = (slot - 1) * 30;
	return { from: hhmm(start), to: hhmm(start + 29) };
}

/**
 * What the service codes seen so far were on. A reading of the tickets seen,
 * so the view says so rather than presenting it as the issuer's own name.
 */
export const LIKELY_SERVICES: Record<number, string> = {
	25: 'national long-distance',
	34: 'regional'
};

function monthDay(year: number, dayOfYear: number): MonthDay | null {
	const iso = dayOfYearDate(year, dayOfYear);
	return iso ? { month: Number(iso.slice(5, 7)), day: Number(iso.slice(8, 10)) } : null;
}

function travelDay(dayOfYear: number): TrenitaliaTicket['travelDay'] {
	// any common year and any leap year give the same two readings
	const leap = monthDay(2024, dayOfYear);
	return leap ? { common: monthDay(2025, dayOfYear), leap } : null;
}

const MONTHS = [
	'January', 'February', 'March', 'April', 'May', 'June',
	'July', 'August', 'September', 'October', 'November', 'December'
];

/** 1st, 2nd, 3rd, 4th, and 11th to 13th, which are th whatever they end in. */
function ordinal(n: number): string {
	const teen = n % 100 >= 11 && n % 100 <= 13;
	const suffix = teen ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');
	return `${n}${suffix}`;
}

/**
 * The travel day in words, with no year: "July 15th" where the two readings
 * agree, and the common year's day first with the leap year's after it where
 * they do not, as in "March 20th (March 19th on leap years)". Day 366 only
 * exists in a leap year, so it is given as that.
 */
export function describeTravelDay(t: TrenitaliaTicket['travelDay']): string | null {
	if (!t) return null;
	const { common, leap } = t;
	const words = (d: MonthDay) => `${MONTHS[d.month - 1]} ${ordinal(d.day)}`;
	if (!common || (common.month === leap.month && common.day === leap.day)) return words(leap);
	return `${words(common)} (${words(leap)} on leap years)`;
}

export function isTrenitalia(data: Uint8Array): boolean {
	if (data.length !== 67) return false;
	const version = (data[0] >> 4) & 0x0f;
	if (version !== 2) return false;
	const d = new Bits(data);
	// RICS 83 is Trenitalia; this variant uses ticket type 16
	return d.int(4, 18) === 83 && d.int(22, 27) === 16;
}

export function parseTrenitalia(data: Uint8Array): TrenitaliaTicket {
	if (!isTrenitalia(data)) throw new Error('not a Trenitalia barcode');
	const d = new Bits(data);
	const dayOfYear = d.int(43, 52);
	return {
		version: d.int(0, 4),
		issuerRics: d.int(4, 18),
		ticketType: d.int(22, 27),
		travelDay: travelDay(dayOfYear),
		dayOfYear,
		timeWindow: timeWindow(d),
		unreserved: d.bool(408),
		trainNumber: d.int(177, 194),
		originStation: station(d, 116),
		destinationStation: station(d, 147),
		cartaFreccia: d.int(77, 109) || null,
		serviceCode: d.int(240, 246) || null,
		coach: hasPlace(d) ? d.int(246, 250) : 0,
		seat: seatOf(d),
		pnr: pnr(d, 270),
		cp: pnr(d, 367),
		ticketNumber: d.int(468, 500),
		salesPoint: d.int(501, 527) ? { office: d.int(501, 517), terminal: d.int(517, 527) } : null,
		unidentified: unidentified(d)
	};
}
