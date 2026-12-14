// SPDX-FileCopyrightText: 2026 ave
// SPDX-License-Identifier: MIT OR EUPL-1.2

/**
 * Date and time helpers for the formats that date themselves by day of the
 * year, that record only part of the year and leave the rest to be assumed,
 * or that count minutes from midnight.
 *
 * Everything here works in UTC. None of these formats carries a time zone, so
 * the calendar arithmetic is done somewhere without daylight saving and the
 * result is read as the wall clock the issuer wrote.
 */

export const pad = (n: number, w = 2) => String(n).padStart(w, '0');

/** The calendar date of a UTC `Date`, as YYYY-MM-DD. */
export const isoDate = (d: Date) =>
	`${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;

/**
 * A year, month and day as an ISO date, or null where the month has no such
 * day. Formats that pack a date as numbers can carry any of them, and 31
 * February is not repaired into 3 March.
 */
export function calendarDate(year: number, month: number, day: number): string | null {
	if (![year, month, day].every(Number.isInteger)) return null;
	const d = new Date(Date.UTC(year, month - 1, day));
	d.setUTCFullYear(year);
	if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) {
		return null;
	}
	return isoDate(d);
}

/** Whether a number can be a day of some year: 1 to 366. */
export const isDayOfYear = (day: number) => Number.isInteger(day) && day >= 1 && day <= 366;

/** A moment as ISO 8601 in UTC, to the second, the way the formats here write one. */
export const isoInstant = (ms: number) => new Date(ms).toISOString().replace(/\.\d+Z$/, 'Z');

/** A day of the year as a UTC date. 1 January is day 1. */
export function dayOfYearUtc(year: number, dayOfYear: number): Date {
	const d = new Date(Date.UTC(year, 0, 1));
	d.setUTCDate(d.getUTCDate() + dayOfYear - 1);
	return d;
}

/** A date `days` later, which is how the offset fields count. */
export function plusDays(base: Date, days: number): Date {
	const d = new Date(base);
	d.setUTCDate(d.getUTCDate() + days);
	return d;
}

/**
 * A day of the year as an ISO date. 1 January is day 1. Day 366 of a common
 * year is rejected rather than rolled into the next one.
 */
export function dayOfYearDate(year: number, dayOfYear: number): string | null {
	if (!isDayOfYear(dayOfYear)) return null;
	const d = dayOfYearUtc(year, dayOfYear);
	if (d.getUTCFullYear() !== year) return null;
	return isoDate(d);
}

/**
 * Pick the year that puts a day of the year closest to the reference date.
 *
 * For the formats that record a day and no year at all. Unlike the last-digit
 * case below the value can date travel rather than issue, so it is free to
 * fall either side of today and the nearest candidate is the best guess.
 */
export function resolveDayOfYear(day: number, now: Date = new Date()): string | null {
	if (!isDayOfYear(day)) return null;
	const year = now.getUTCFullYear();
	let best: Date | null = null;
	for (const candidate of [year - 1, year, year + 1]) {
		const date = dayOfYearUtc(candidate, day);
		// day 366 only exists in a leap year, and would otherwise roll over
		// into 1 January of the next
		if (date.getUTCFullYear() !== candidate) continue;
		if (!best || Math.abs(date.getTime() - now.getTime()) < Math.abs(best.getTime() - now.getTime())) {
			best = date;
		}
	}
	return best ? isoDate(best) : null;
}

/**
 * The first date that falls on a day of the year, on or after an ISO date.
 *
 * For a day with no year that has to come after one that has it: travel after
 * issue, the end of validity after its start. A day earlier in the year than
 * the one it follows belongs to the year after, which is how a ticket bought
 * in December for January reads.
 */
export function dayOfYearOnOrAfter(day: number, from: string): string | null {
	const year = Number(from.slice(0, 4));
	if (!Number.isInteger(year)) return null;
	// the same year or the next; day 366 of a common year is rejected rather
	// than carried off to whichever leap year comes along
	for (const candidate of [year, year + 1]) {
		const date = dayOfYearDate(candidate, day);
		if (date !== null && date >= from) return date;
	}
	return null;
}

export interface MonthDay {
	/** 1 to 12. */
	month: number;
	day: number;
}

/**
 * A day of the year whose year is not known. Days after 28 February fall a
 * day earlier in a leap year, so both readings are kept: `common` is null for
 * day 366, which only a leap year has.
 */
export interface YearlessDay {
	common: MonthDay | null;
	leap: MonthDay;
}

function monthDay(year: number, dayOfYear: number): MonthDay | null {
	const iso = dayOfYearDate(year, dayOfYear);
	return iso ? { month: Number(iso.slice(5, 7)), day: Number(iso.slice(8, 10)) } : null;
}

/**
 * A day of the year with no year attached, for the formats that carry none
 * and give nothing to infer one from. Guessing the year from today's date
 * reads a ticket from last spring as one for next spring, so a parser that
 * cannot tell keeps the day without one.
 */
export function yearlessDay(dayOfYear: number): YearlessDay | null {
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

/** A month and day in words, "July 15th". */
export const describeMonthDay = (d: MonthDay) => `${MONTHS[d.month - 1]} ${ordinal(d.day)}`;

/**
 * A yearless day in words: "July 15th" where the two readings agree, and the
 * common year's day first with the leap year's after it where they do not, as
 * in "March 20th (March 19th on leap years)". Day 366 only exists in a leap
 * year, so it is given as that.
 */
export function describeYearlessDay(t: YearlessDay | null): string | null {
	if (!t) return null;
	const { common, leap } = t;
	if (!common || (common.month === leap.month && common.day === leap.day)) {
		return describeMonthDay(leap);
	}
	return `${describeMonthDay(common)} (${describeMonthDay(leap)} on leap years)`;
}

/**
 * Expand the last digit of a year into a full one.
 *
 * Some records carry a single digit and leave the decade to the reader, so it
 * has to be assumed. The digit always dates the ticket's issue rather than
 * its travel, and nothing is issued in the future, so take the most recent
 * year ending in that digit that has already begun. The answer sits in the
 * ten year window ending today; a ticket older than that reads as one decade
 * too new, which is the least surprising way to be wrong.
 *
 * Travel later than the issuing year still works, because the fields counted
 * against this one are free to run past its end.
 */
export function lastDigitYear(digit: number, now: Date = new Date()): number | null {
	if (!Number.isInteger(digit) || digit < 0 || digit > 9) return null;
	const limit = now.getUTCFullYear();
	const candidate = Math.floor(limit / 10) * 10 + digit;
	return candidate <= limit ? candidate : candidate - 10;
}

/**
 * Minutes from midnight as HH:MM. Past a day it wraps, since the formats that
 * count this way use the overflow to mean the small hours of the next day and
 * date it separately.
 */
export function timeOfDay(minutes: number): string {
	return `${pad(Math.floor(minutes / 60) % 24)}:${pad(minutes % 60)}`;
}
