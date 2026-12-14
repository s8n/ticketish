// SPDX-FileCopyrightText: 2026 ave
// SPDX-License-Identifier: MIT OR EUPL-1.2

/** Display formatting helpers (German locale conventions, de-DE dates). */
import { spacedHex } from './bytes.ts';

export function fmtDate(iso: string | null | undefined): string {
	if (!iso) return '–';
	const [date, time] = iso.split('T');
	const [y, m, d] = date.split('-');
	if (!y || !m || !d) return iso;
	return time ? `${d}.${m}.${y} ${time}` : `${d}.${m}.${y}`;
}

/**
 * The same, or null where there is no date, for the row lists that leave a
 * row out on null. `fmtDate` shows an en dash instead, which is right in a
 * sentence and wrong in a list of fields.
 */
export const fmtDateOrNull = (iso: string | null | undefined): string | null =>
	iso ? fmtDate(iso) : null;

/**
 * A local date-time to the minute, as a ticket prints it, or null. The value
 * is the wall clock the issuer wrote, so nothing is converted, and seconds
 * the barcode happens to carry are left off.
 */
export function fmtDateTimeOrNull(iso: string | null | undefined): string | null {
	if (!iso) return null;
	const time = iso.slice(11, 16);
	return time ? `${fmtDate(iso.slice(0, 10))} ${time}` : fmtDate(iso.slice(0, 10));
}

export function fmtPrice(cents: number | undefined, currency = 'EUR', fract = 2): string | null {
	if (cents === undefined) return null;
	const value = cents / 10 ** fract;
	return `${value.toLocaleString('de-DE', { minimumFractionDigits: fract })} ${currency}`;
}

export function fmtClass(classCode: string | undefined): string | null {
	if (!classCode) return null;
	if (classCode === 'notApplicable') return null;
	const map: Record<string, string> = { first: '1st class', second: '2nd class' };
	return map[classCode] ?? classCode;
}

/**
 * A class written as a digit, the way the national formats write it: 1 and 2
 * in words, anything else as printed, since on some tickets the same place
 * holds a fare letter rather than a class.
 */
export function digitClassLabel(code: string | number | null | undefined): string | null {
	const trimmed = String(code ?? '').trim();
	if (!trimmed) return null;
	return ({ '1': '1st class', '2': '2nd class' } as Record<string, string>)[trimmed] ?? trimmed;
}

/**
 * A timestamp as the local wall clock somewhere, in the day.month.year hh:mm
 * shape the rest of the UI uses.
 *
 * The records that need this are read where the train runs rather than where
 * the reader is, so the zone is named per format: a MÁV departure is Budapest
 * time whoever is looking at it.
 */
export function fmtZoned(
	when: string | number | Date | null | undefined,
	timeZone: string
): string | null {
	if (when === null || when === undefined || when === '') return null;
	const date = new Date(when);
	if (Number.isNaN(date.getTime())) return null;
	const formatted = new Intl.DateTimeFormat('de-DE', {
		timeZone,
		day: '2-digit',
		month: '2-digit',
		year: 'numeric',
		hour: '2-digit',
		minute: '2-digit'
	}).format(date);
	return formatted.replace(',', '');
}

/**
 * An ISO date-time that may or may not say which zone it is in. One that
 * does is an instant, and is shown as the wall clock in `timeZone`, the way
 * `fmtZoned` shows it; one that does not is a wall clock already, and is
 * shown as written.
 */
export function fmtStamp(value: string | null | undefined, timeZone: string): string {
	if (value && /(?:Z|[+-]\d{2}:\d{2})$/.test(value)) return fmtZoned(value, timeZone) ?? value;
	return fmtDate(value);
}

/**
 * An instant as the wall clock in a named zone, with the offset that applied
 * at that moment.
 *
 * This is the reverse of the problem every other format here has. Most of them
 * print a wall clock and never say which zone it is in; a NOVA timestamp is
 * epoch milliseconds, so the moment is exact and the local reading is what has
 * to be worked out. Intl knows the rules, including which side of a daylight
 * saving switch the instant fell on, so it does both halves at once.
 */
export function localInZone(
	msecs: number | null | undefined,
	timeZone: string
): { local: string; utcOffset: number } | null {
	if (msecs === null || msecs === undefined) return null;
	const date = new Date(msecs);
	if (Number.isNaN(date.getTime())) return null;
	const parts = new Intl.DateTimeFormat('en-GB', {
		timeZone,
		year: 'numeric',
		month: '2-digit',
		day: '2-digit',
		hour: '2-digit',
		minute: '2-digit',
		hourCycle: 'h23',
		timeZoneName: 'longOffset'
	}).formatToParts(date);
	const part = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
	const zone = /GMT([+-])(\d{2}):(\d{2})/.exec(part('timeZoneName'));
	return {
		local: `${part('year')}-${part('month')}-${part('day')}T${part('hour')}:${part('minute')}`,
		// a bare "GMT", with no offset after it, is UTC itself
		utcOffset: zone ? (zone[1] === '-' ? -1 : 1) * (Number(zone[2]) * 60 + Number(zone[3])) : 0
	};
}

/**
 * A name with the code it was read from beside it, "Name (code)", for the
 * places where the code is what the barcode says and the name is this app's
 * reading of it. Without a name the code stands alone, or `unnamed` where a
 * bare number would not say what it is.
 */
export const withCode = (
	name: string | null | undefined,
	code: string | number,
	unnamed: string = String(code)
): string => (name ? `${name} (${code})` : unnamed);

/**
 * "2 of 3", for a ticket that is one of several issued together, or null
 * where the count is missing or the ticket is the only one, since "1 of 1"
 * says nothing the card does not.
 */
export function fmtSequence(
	index: number | null | undefined,
	total: number | null | undefined
): string | null {
	return index && total && total > 1 ? `${index} of ${total}` : null;
}

/**
 * Where a reservation puts someone, "coach 5 · seat 12", or null where it
 * names neither. `coachWord` is for the operators that call it a car.
 */
export function fmtPlace(
	coach: string | number | null | undefined,
	seat: string | number | null | undefined,
	coachWord = 'coach'
): string | null {
	return (
		[coach ? `${coachWord} ${coach}` : null, seat ? `seat ${seat}` : null]
			.filter(Boolean)
			.join(' · ') || null
	);
}

/** Heads on a ticket, "2 adults, 1 child", or null where it counts none. */
export function fmtTravellers(
	adults: number | null | undefined,
	children: number | null | undefined
): string | null {
	const count = (n: number | null | undefined, one: string, many: string) =>
		n ? `${n} ${n === 1 ? one : many}` : null;
	return (
		[count(adults, 'adult', 'adults'), count(children, 'child', 'children')]
			.filter(Boolean)
			.join(', ') || null
	);
}

/**
 * The codes a route was read from, "FRPNO → GBSPX", once names have taken
 * their place on the route line, and null while the line still shows them.
 * The codes are what the barcode actually says, so they stay on the card.
 * Each end is its code and what the route line shows for it.
 */
export function routeCodes(
	[fromCode, fromShown]: [string, string | null],
	[toCode, toShown]: [string, string | null]
): string | null {
	return fromShown !== fromCode || toShown !== toCode ? `${fromCode} → ${toCode}` : null;
}

/** A length of time in units, each part optional. */
export interface DurationParts {
	years?: number;
	months?: number;
	weeks?: number;
	days?: number;
	hours?: number;
	minutes?: number;
	seconds?: number;
}

const DURATION_UNITS = ['year', 'month', 'week', 'day', 'hour', 'minute', 'second'] as const;

/**
 * A duration in words, "1 day 2 hours 30 minutes". A number is minutes, and
 * is split into days, hours and minutes with the empty ones left out; parts
 * are shown as given, which keeps a duration that was written as 90 minutes
 * reading as 90 minutes.
 */
export function fmtDuration(duration: number | DurationParts): string {
	const parts: DurationParts =
		typeof duration === 'number'
			? {
					days: Math.floor(duration / 1440) || undefined,
					hours: Math.floor((duration % 1440) / 60) || undefined,
					minutes: duration % 60 || (duration ? undefined : 0)
				}
			: duration;
	return DURATION_UNITS.flatMap((unit) => {
		const n = parts[`${unit}s`];
		return n === undefined ? [] : [`${n} ${unit}${n === 1 ? '' : 's'}`];
	}).join(' ');
}

/** Drop leading zeros but keep a single one, so "000" reads as "0". */
export const unpad = (value: string) => value.replace(/^0+(?=\d)/, '');

/** Blank and all-zero blocks carry nothing, so they are not worth showing. */
export const meaningful = (value: string) => (/^[0\s]*$/.test(value) ? null : value.trim());

export function hexDump(bytes: Uint8Array): string {
	const lines: string[] = [];
	for (let off = 0; off < bytes.length; off += 16) {
		const chunk = bytes.subarray(off, off + 16);
		const hex = spacedHex(chunk);
		const asc = [...chunk].map((b) => (b >= 0x20 && b < 0x7f ? String.fromCharCode(b) : '·')).join('');
		lines.push(`${off.toString(16).padStart(4, '0')}  ${hex.padEnd(47)}  ${asc}`);
	}
	return lines.join('\n');
}

/** Human labels for FCB document choice names. */
export function docTypeLabel(type: string): string {
	const map: Record<string, string> = {
		openTicket: 'Open ticket',
		reservation: 'Reservation',
		pass: 'Pass',
		customerCard: 'Customer card',
		carCarriageReservation: 'Car carriage reservation',
		voucher: 'Voucher',
		counterMark: 'Countermark',
		parkingGround: 'Parking',
		fipTicket: 'FIP ticket',
		stationPassage: 'Station passage',
		delayConfirmation: 'Delay confirmation',
		extension: 'Extension'
	};
	return map[type] ?? type;
}
