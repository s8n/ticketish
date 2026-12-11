// SPDX-FileCopyrightText: 2026 ave
// SPDX-License-Identifier: MIT OR EUPL-1.2

/**
 * Trenitalia barcodes.
 *
 * A 67-byte bit-packed payload that opens with an SSB-style header (version,
 * RICS 83, key id, ticket type 16) but whose body follows no published
 * specification. The offsets below were established by diffing four real
 * barcodes against their printed tickets, covering both reserved and
 * unreserved fares, so every field is confirmed by tickets that disagree on
 * its value.
 *
 * Note the seat: the number is a 6-bit integer and the coach letter a 6-bit
 * character from the same alphabet, so seat 21D stores 21 rather than the
 * digits "2" and "1".
 *
 * The origin and destination are UIC location codes, 24 bits each, with
 * seven bits between them that are not identified. They were read against a
 * printed ticket, whose stations they name. Its codes both had a zero top
 * bit, so whether the fields start there or one bit later is settled by
 * width rather than by data: 23 bits stops short of 8388608, and the codes
 * for the Netherlands, Belgium, Luxembourg, France and Switzerland are all
 * above it, which a carrier that sells through to Paris and Zürich needs.
 *
 * The code printed as CP is six 6-bit alphanumerics, the alphabet the PNR
 * uses, at bits 367 to 403. That position and width come from one ticket:
 * the six characters printed are the six found there, and the bits before
 * them are not identified, so a longer code on another ticket may start
 * earlier.
 *
 * Bit 250, just after the coach, is set on regional tickets that carry a
 * reservation but no seat. The coach and seat bits around it are filled on
 * those too and do not name a place, so the parser reads no place there.
 *
 * The CartaFRECCIA loyalty number sits in the 32 bits before bit 109,
 * filled on the ticket of the passenger whose card the booking was made with
 * and zero on everyone else's. Bit 109 itself is set on every ticket seen.
 *
 * The six bits at 240 are filled on every reserved ticket and look like a
 * service code: 25 on every Frecciarossa ticket, first class and standard
 * alike, 34 on a reserved regional and 0 on an unreserved one. Those two
 * names are a reading of three values and are labelled as unconfirmed.
 *
 * The departure time is only a half hour slot, in the six bits between the
 * destination and the train number: 1 is 00:00 to 00:29, 2 is 00:30 to
 * 00:59, and so on, with 0 left for none. The minute the ticket prints is
 * not stored anywhere, so the slot is all there is to show. Confirmed on
 * tickets across seven different slots, morning to evening.
 */
import { Bits } from '../bits.ts';
import { resolveDayOfYear } from '../dates.ts';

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
	/** Departure date (ISO). The payload holds only a day of the year. */
	departureDate: string | null;
	dayOfYear: number;
	/** The half hour the train departs in, as HH:MM, or null where unset. */
	departureWindow: { from: string; to: string } | null;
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
	entitlementNumber: number;
	/** Every bit no field above reads, in ranges, with what is known of each. */
	unidentified: UnidentifiedField[];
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
export const UNIDENTIFIED: readonly (readonly [start: number, end: number, hint: string])[] = [
	[18, 22, 'Where SSB puts the signature key id. Zero on every ticket seen.'],
	[27, 43, 'The same on every ticket seen.'],
	[
		52,
		61,
		'A day of the year: the travel day plus 3 on Frecciarossa tickets, the travel day itself on regional ones.'
	],
	[61, 77, 'Zero on every ticket seen.'],
	[109, 110, 'Set on every ticket seen.'],
	[110, 116, 'Zero on every ticket seen.'],
	[140, 147, 'The same on every ticket seen.'],
	[194, 240, 'Zero on every ticket seen.'],
	[263, 270, 'Zero on every ticket seen.'],
	[306, 343, 'Zero on every ticket seen.'],
	[343, 355, 'Filled where the ticket has a CP, with the same value on every one seen.'],
	[355, 367, 'Zero on every ticket seen.'],
	[403, 412, 'Bit 408 is set on an unreserved regional ticket and clear on the rest.'],
	[412, 468, 'The same on every ticket seen.'],
	[500, 527, 'Filled only on a ticket printed at a counter.'],
	[
		527,
		536,
		'A day of the year. Equal to the travel day on every ticket seen, all of which were bought on the day they were used, so it may be either.'
	]
];

function unidentified(d: Bits): UnidentifiedField[] {
	return UNIDENTIFIED.map(([start, end, hint]) => {
		let bits = '';
		for (let i = start; i < end; i++) bits += d.bit(i);
		return { start, end, bits, value: end - start <= 32 ? d.int(start, end) : null, hint };
	});
}

/** Set on regional reservations, where the coach and seat bits are not a place. */
const noPlace = (d: Bits): boolean => d.int(250, 251) === 1;

function seatOf(d: Bits): string {
	if (noPlace(d)) return '';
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
function departureWindow(d: Bits): { from: string; to: string } | null {
	const slot = d.int(171, 177);
	if (slot < 1 || slot > 48) return null;
	const start = (slot - 1) * 30;
	return { from: hhmm(start), to: hhmm(start + 29) };
}

/**
 * What the service codes seen so far were on. A guess from three values, so
 * the view says so rather than presenting it as the issuer's own name.
 */
export const LIKELY_SERVICES: Record<number, string> = {
	25: 'Frecciarossa',
	34: 'Regionale'
};

export function isTrenitalia(data: Uint8Array): boolean {
	if (data.length !== 67) return false;
	const version = (data[0] >> 4) & 0x0f;
	if (version !== 2) return false;
	const d = new Bits(data);
	// RICS 83 is Trenitalia; this variant uses ticket type 16
	return d.int(4, 18) === 83 && d.int(22, 27) === 16;
}

export function parseTrenitalia(data: Uint8Array, now: Date = new Date()): TrenitaliaTicket {
	if (!isTrenitalia(data)) throw new Error('not a Trenitalia barcode');
	const d = new Bits(data);
	const dayOfYear = d.int(43, 52);
	return {
		version: d.int(0, 4),
		issuerRics: d.int(4, 18),
		ticketType: d.int(22, 27),
		departureDate: resolveDayOfYear(dayOfYear, now),
		dayOfYear,
		departureWindow: departureWindow(d),
		trainNumber: d.int(177, 194),
		originStation: station(d, 116),
		destinationStation: station(d, 147),
		cartaFreccia: d.int(77, 109) || null,
		serviceCode: d.int(240, 246) || null,
		coach: noPlace(d) ? 0 : d.int(246, 250),
		seat: seatOf(d),
		pnr: pnr(d, 270),
		cp: pnr(d, 367),
		entitlementNumber: d.int(468, 500),
		unidentified: unidentified(d)
	};
}
