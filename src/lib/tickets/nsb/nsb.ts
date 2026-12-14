// SPDX-FileCopyrightText: 2026 ave
// SPDX-License-Identifier: MIT OR EUPL-1.2

/**
 * NSB (now Vy) tickets, the Norwegian railway.
 *
 * The QR holds base64 text rather than bytes, and what it decodes to is
 * bit-packed binary opening with a fixed five byte signature. No
 * specification is published, zuegli has no parser for it, and
 * trainticket.wiki has no Norwegian page.
 *
 * Each date is a fourteen bit count of days from 1 January 1997, and each
 * time an eleven bit count of minutes since midnight directly after it:
 *
 *   bit 266  departure day     bit 280  departure time
 *   bit 291  arrival day       bit 305  arrival time
 *
 * Both were checked against tickets whose faces print them. A record
 * describes everything its symbol covers: where a ticket has a symbol per leg
 * each gives its own leg, and where one symbol covers several legs the pair is
 * the start of the first and the end of the last.
 * The same pairs come again further on, the arrival at 470 and the departure
 * at 515, and a record with more than one leg also carries the onward leg's
 * departure at an offset that moves with its length. Those repeats are listed
 * with the unidentified ranges rather than read as segments.
 *
 * Two more day and minute pairs, at 149 and 408, give a day exactly 90 days
 * before the travel day on every ticket seen, with minutes a few apart
 * between the two copies. What they date is not known, so they are listed
 * rather than named. The stations, fare and reference number printed on the
 * faces are not placed.
 */
import { Bits } from '../bits.ts';
import { fromBase64, hex, isPrintableAscii, startsWith } from '../bytes.ts';
import { isoDate, plusDays, timeOfDay } from '../dates.ts';
import { unidentifiedBits, type Range, type UnidentifiedField } from '../unidentified.ts';

/** Every sample opens with this, and nothing else here does. */
const MAGIC = [0xe0, 0x00, 0x80, 0x01, 0x5f];

/** Shortest payload seen is 103 bytes; the signature alone is not enough. */
const MIN_BYTES = 90;

/** Days since 1 January 1997 as a fourteen bit field, minutes after it in eleven. */
const DEPARTURE_BIT = 266;
const ARRIVAL_BIT = 291;
const DAY_BITS = 14;
const TIME_BITS = 11;
const EPOCH = Date.UTC(1997, 0, 1);

/** The last bit of the fixed part; what follows varies with the journey. */
const FIXED_END = 540;

/**
 * The ranges no field reads, up to the end of the fixed part. Together with
 * the signature and the two dated times they cover it exactly once, which a
 * test checks; the rest of the record follows as one more range. The hints
 * describe what the tickets read so far had there.
 */
export const UNIDENTIFIED: readonly Range[] = [
	[40, 74, 'Differs on every ticket, and between the two symbols of one ticket.'],
	[74, 140, 'The same on every ticket seen.'],
	[140, 149, 'Differs on every ticket, and between the two symbols of one ticket.'],
	[
		149,
		163,
		'A day count from 1 January 1997, like the travel dates: exactly 90 days before the travel day on every ticket seen.'
	],
	[
		163,
		174,
		'Minutes since midnight, following the day before them. Two to four minutes later than the copy at bit 422.'
	],
	[174, 238, 'The same on every ticket seen.'],
	[238, 260, 'Differs on every ticket, and between the two symbols of one ticket.'],
	[260, 266, 'The same on every ticket seen.'],
	[316, 342, 'The same on every ticket seen.'],
	[
		342,
		362,
		'Differs between tickets, and is a multiple of 250 on every one seen. The first symbol of a two-symbol ticket has at bit 382 what the second has here, the way one leg ends where the next begins: perhaps the origin, in a numbering not identified.'
	],
	[362, 382, 'Zero on every ticket seen.'],
	[
		382,
		402,
		'Differs between tickets, and is a multiple of 250 on every one seen: perhaps the destination, in the same numbering as bit 342.'
	],
	[402, 408, 'The same on every ticket seen.'],
	[408, 422, 'The same day as bit 149, 90 days before the travel day on every ticket seen.'],
	[422, 433, 'Minutes since midnight, two to four minutes earlier than the copy at bit 163.'],
	[433, 470, 'The same on every ticket seen.'],
	[470, 484, 'The arrival day again.'],
	[484, 495, 'The arrival time again.'],
	[495, 515, 'Differs between tickets.'],
	[515, 529, 'The departure day again.'],
	[529, 540, 'The departure time again.']
];

const REST =
	'The rest of the record, whose length varies with the journey. A record covering more than one leg carries the onward leg\'s departure day and time in here, at an offset that moves with the record.';

export interface NsbTicket {
	/** ISO date and local time as printed, since the record carries no zone. */
	departureDate: string;
	departure: string | null;
	arrivalDate: string;
	arrival: string | null;
	/** Every bit no field above reads, in ranges, with what is known of each. */
	unidentified: UnidentifiedField[];
	/** The decoded payload, for anyone taking the format further. */
	bodyHex: string;
	byteLength: number;
}

const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

function decodeBase64(data: Uint8Array): Uint8Array | null {
	// base64 is ASCII, so anything else rules the payload out at once
	if (data.length < 120 || !isPrintableAscii(data)) return null;
	const text = new TextDecoder().decode(data);
	if (!BASE64.test(text)) return null;
	const padded = text + '='.repeat((4 - (text.length % 4)) % 4);
	try {
		return fromBase64(padded);
	} catch {
		return null;
	}
}

/** Minutes since midnight as HH:MM, or null when it is not a time of day. */
function timeOrNull(minutes: number): string | null {
	return minutes < 1440 ? timeOfDay(minutes) : null;
}

const day = (d: Bits, start: number): string =>
	isoDate(plusDays(new Date(EPOCH), d.int(start, start + DAY_BITS)));

const time = (d: Bits, start: number): string | null =>
	timeOrNull(d.int(start + DAY_BITS, start + DAY_BITS + TIME_BITS));

const hasMagic = (body: Uint8Array) =>
	body.length >= MIN_BYTES && startsWith(body, MAGIC);

export function isNsb(data: Uint8Array): boolean {
	const body = decodeBase64(data);
	return !!body && hasMagic(body);
}

export function parseNsb(data: Uint8Array): NsbTicket {
	const body = decodeBase64(data);
	if (!body || !hasMagic(body)) throw new Error('not an NSB ticket');
	const d = new Bits(body);
	return {
		departureDate: day(d, DEPARTURE_BIT),
		departure: time(d, DEPARTURE_BIT),
		arrivalDate: day(d, ARRIVAL_BIT),
		arrival: time(d, ARRIVAL_BIT),
		unidentified: unidentifiedBits(d, [...UNIDENTIFIED, [FIXED_END, body.length * 8, REST]]),
		byteLength: body.length,
		bodyHex: hex(body)
	};
}
