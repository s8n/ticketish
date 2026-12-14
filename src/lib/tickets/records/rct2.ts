// SPDX-FileCopyrightText: 2026 ave
// SPDX-License-Identifier: EUPL-1.2
// Ported from zuegli (EUPL-1.2), so it cannot also be offered under MIT.

/**
 * What an RCT2 printed layout says, read from the areas the standard puts
 * each item in.
 *
 * Some issuers put nothing in their barcode but the header and the layout:
 * SNCB, NS, CFL and Snälltåget among them. Everything their tickets say is in
 * the 72 by 15 grid a U_TLAY record draws, so the only way to show a route or
 * a price is to read it back out of the cells RCT2 reserves for them:
 *
 *   rows 0 to 2, from column 12   title
 *   rows 0 to 2, from column 52   traveller
 *   row 2, column 5               carrier code, after "CIV"
 *   row 3                         validity, or just the year
 *   rows 6 and 7                  one trip each: date at 1, time at 7,
 *                                 from at 12, to at 32, arrival date and
 *                                 time at 52 and 58, class at 65
 *   rows 8 to 11                  train, coach and seat, or the route
 *   rows 13 and 14, column 52     price
 *
 * Ported from zuegli's `main/uic/rct2_parse.py`: the areas, the way a field
 * wraps at its width, the validity patterns, NS writing a trip's date and time
 * as one ddmmyyHHMM run, and Benerail writing the route's carrier brackets
 * and separators as [ ] and %. Two things are added here. A date with no
 * year on the ticket is kept as a month and day rather than given one, unless
 * the row 3 year or validity range says which year it falls in. And a field
 * is read only in the area it starts in: one that runs on into the next area
 * is a layout that does not follow the RCT2 areas there, and the slice of its
 * text that overflows would otherwise be shown as a title or a station it is
 * not.
 */
import { calendarDate, type MonthDay } from '../dates.ts';
import type { LayoutField } from './utlay.ts';

const ROWS = 16;
const COLUMNS = 73;

/** A date and time a trip row prints, as far as it can be dated. */
export interface Rct2Moment {
	/** ISO date, where the ticket says which year it is. */
	date: string | null;
	/** The day and month alone, where it does not. */
	monthDay: MonthDay | null;
	/** HH:MM. */
	time: string | null;
}

export interface Rct2Trip {
	from: string | null;
	to: string | null;
	departure: Rct2Moment | null;
	arrival: Rct2Moment | null;
}

export interface Rct2Summary {
	title: string | null;
	/** The passenger's name, for the issuers known to print it in one place. */
	traveller: string | null;
	/** RICS code printed after CIV, or null where there is none. */
	carrierRics: number | null;
	travelClass: string | null;
	/** Currency and amount, as printed. */
	price: string | null;
	/** ISO dates from the validity line. */
	validFrom: string | null;
	validUntil: string | null;
	trips: Rct2Trip[];
	/** The train, coach and seat lines, or the route, as printed. */
	details: string[];
}

/**
 * The lines a field prints. A field that carries its own line breaks keeps
 * them; one that does not wraps at its width, which is how a text longer than
 * its field still lands inside the grid.
 */
export function fieldLines(f: Pick<LayoutField, 'text' | 'width'>): string[] {
	if (f.text.includes('\n') || f.width <= 0) return f.text.split('\n');
	const chars = [...f.text];
	const lines: string[] = [];
	for (let i = 0; i < chars.length; i += f.width) lines.push(chars.slice(i, i + f.width).join(''));
	return lines.length ? lines : [''];
}

interface Cell {
	char: string;
	/** The field that wrote it, so an area can tell where its text came from. */
	field: LayoutField;
}

class Grid {
	cells: (Cell | null)[][] = Array.from({ length: ROWS }, () => Array(COLUMNS).fill(null));

	constructor(fields: readonly LayoutField[]) {
		for (const field of fields) {
			fieldLines(field).forEach((line, y) => {
				[...line].forEach((char, x) => {
					const row = field.line + y;
					const col = field.column + x;
					if (row >= 0 && row < ROWS && col >= 0 && col < COLUMNS) {
						this.cells[row][col] = { char, field };
					}
				});
			});
		}
	}

	/**
	 * The text of an area, one trimmed line per row, leaving out what fields
	 * that start outside the area print into it.
	 */
	read(top: number, left: number, width: number, height: number): string {
		const inside = (f: LayoutField) =>
			f.line >= top && f.line < top + height && f.column >= left && f.column < left + width;
		const lines: string[] = [];
		for (let y = top; y < top + height; y++) {
			let line = '';
			for (let x = left; x < left + width; x++) {
				const cell = this.cells[y][x];
				line += cell && inside(cell.field) ? cell.char : ' ';
			}
			lines.push(line.trim());
		}
		return lines.join('\n').trim();
	}
}

/** zuegli's trim: the stars and dashes a layout pads its fields with. */
const clean = (text: string, extra = '') =>
	text.replace(new RegExp(`^[*\\-\\s${extra}]+|[*\\-\\s${extra}]+$`, 'g'), '');

const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim();

const orNull = (text: string) => text || null;

/** Issuers that write a trip's date and time as one ddmmyyHHMM run at column 1. */
const NS_DATE_TIME = new Set([84, 1084, 1184, 3095, 3509, 3606, 3626]);

/** Benerail, which writes the route's < > and * as [ ] and %. */
const BENERAIL = new Set([1084, 1088, 1184]);

/** Issuers that print the passenger's name alone on the first traveller row. */
const NAME_FIRST = new Set([
	60, 1084, 1174, 3453, 5211, 3153, 3243, 3818, 3591, 3348, 3076, 5143, 3135
]);

/** Benerail's traveller area: the name, then a count and an age category. */
const BENERAIL_NAME = new Set([1088, 1184]);

const YEAR_ONLY = /^(?:Gültig: |GYLDIG: )?(\d{4})$/;

/**
 * The validity line. zuegli lists each issuer's wording; this is the same
 * set read as one pattern: an optional label, a date, a word or dash, a date.
 * Snälltåget runs the dates into "TO" without spaces.
 */
const VALIDITY =
	/^(?:[^\d]*?)\s*(\d{2})[./](\d{2})[./](\d{4})\s*(?:TO|till|bis|tot|Gültig bis|-)\s*(\d{2})[./](\d{2})[./](\d{4})$/i;

function validity(line: string): [string, string] | null {
	const m = VALIDITY.exec(line);
	if (!m) return null;
	const [, sd, sm, sy, ed, em, ey] = m.map(Number);
	const from = calendarDate(sy, sm, sd);
	const until = calendarDate(ey, em, ed);
	return from && until ? [from, until] : null;
}

function timeOf(text: string): string | null {
	const m = /^(\d{1,2})[:.](\d{2})$/.exec(text);
	if (!m) return null;
	const [h, min] = [Number(m[1]), Number(m[2])];
	return h < 24 && min < 60 ? `${m[1].padStart(2, '0')}:${m[2]}` : null;
}

function monthDayOf(text: string): MonthDay | null {
	const m = /^(\d{1,2})[./](\d{1,2})\.?$/.exec(text);
	if (!m) return null;
	const [day, month] = [Number(m[1]), Number(m[2])];
	// 2024 has a 29 February, so only days no year has are refused
	return calendarDate(2024, month, day) ? { month, day } : null;
}

/** NS's ddmmyyHHMM, as an ISO date and a time. */
function nsDateTime(text: string): Rct2Moment | null {
	const m = /^(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/.exec(text);
	if (!m) return null;
	const date = calendarDate(2000 + Number(m[3]), Number(m[2]), Number(m[1]));
	const time = timeOf(`${m[4]}:${m[5]}`);
	return date && time ? { date, monthDay: null, time } : null;
}

const iso = (year: number, d: MonthDay) => calendarDate(year, d.month, d.day);

/**
 * Give a month and day its year where the ticket settles it: the year on the
 * row 3 line, or the one year that puts it inside the validity range.
 */
function dated(
	monthDay: MonthDay | null,
	time: string | null,
	year: number | null,
	range: [string, string] | null
): Rct2Moment | null {
	if (!monthDay && !time) return null;
	let date: string | null = null;
	if (monthDay && year !== null) date = iso(year, monthDay);
	else if (monthDay && range) {
		const years = new Set([Number(range[0].slice(0, 4)), Number(range[1].slice(0, 4))]);
		const fits = [...years]
			.map((y) => iso(y, monthDay))
			.filter((d): d is string => !!d && d >= range[0] && d <= range[1]);
		if (fits.length === 1) date = fits[0];
	}
	return { date, monthDay: date ? null : monthDay, time };
}

function trip(
	grid: Grid,
	row: number,
	issuerRics: number | undefined,
	year: number | null,
	range: [string, string] | null
): Rct2Trip | null {
	const strip = (text: string) => clean(text, '>');
	const from = strip(grid.read(row, 12, 20, 1));
	const to = strip(grid.read(row, 32, 20, 1));
	let departure: Rct2Moment | null;
	let arrival: Rct2Moment | null;
	let printed: boolean;
	if (issuerRics !== undefined && NS_DATE_TIME.has(issuerRics)) {
		const dep = strip(grid.read(row, 1, 10, 1));
		const arr = strip(grid.read(row, 52, 10, 1));
		departure = nsDateTime(dep);
		arrival = nsDateTime(arr);
		printed = !!(dep || arr);
	} else {
		const depDate = strip(grid.read(row, 1, 5, 1));
		const depTime = strip(grid.read(row, 7, 5, 1));
		const arrDate = strip(grid.read(row, 52, 5, 1));
		const arrTime = strip(grid.read(row, 58, 5, 1));
		departure = dated(monthDayOf(depDate), timeOf(depTime), year, range);
		arrival = dated(monthDayOf(arrDate), timeOf(arrTime), year, range);
		// an arrival dated earlier than its departure is in the next year
		if (year !== null && departure?.date && arrival?.date && arrival.date < departure.date) {
			arrival = { ...arrival, date: iso(year + 1, monthDayOf(arrDate)!) };
		}
		printed = !!(depDate || depTime || arrDate || arrTime);
	}
	if (!printed && !from && !to) return null;
	return { from: orNull(from), to: orNull(to), departure, arrival };
}

function travellerName(area: string, issuerRics: number | undefined): string | null {
	if (issuerRics === undefined) return null;
	if (BENERAIL_NAME.has(issuerRics)) {
		const m = /^(.*)\n(\d\d) (.*)$/.exec(area);
		if (m) return orNull(oneLine(m[1]));
	}
	if (NAME_FIRST.has(issuerRics)) return orNull(oneLine(area.split('\n')[0]));
	return null;
}

/** The currency and amount, without the stars that pad them. */
function priceOf(area: string): string | null {
	const m = /\b([A-Z]{3})[\s*]*(\d[\d.,]*\d|\d)/.exec(area);
	if (m) return `${m[1]} ${m[2]}`;
	return orNull(oneLine(clean(area.split('\n')[0])));
}

/**
 * Read an RCT2 grid. `issuerRics` is the envelope's issuer, which decides the
 * issuer quirks above; the carrier printed after CIV decides the Benerail one,
 * as in zuegli.
 */
export function readRct2(fields: readonly LayoutField[], issuerRics?: number): Rct2Summary {
	const grid = new Grid(fields);

	const carrier = Number.parseInt(grid.read(2, 5, 4, 1), 10);
	const carrierRics = Number.isInteger(carrier) && carrier > 0 ? carrier : null;

	const extra = clean(grid.read(3, 0, 52, 1));
	const yearMatch = YEAR_ONLY.exec(extra);
	const year = yearMatch ? Number(yearMatch[1]) : null;
	const range = validity(extra);

	const trips = [6, 7]
		.map((row) => trip(grid, row, issuerRics, year, range))
		.filter((t): t is Rct2Trip => t !== null);

	const details = clean(grid.read(8, 0, 72, 4))
		.split('\n')
		.map(oneLine)
		.filter(Boolean);
	// zuegli swaps the brackets in row 8 alone. The first detail line is row
	// 8's only when row 8 prints something; otherwise it is a later row's.
	if (
		carrierRics !== null &&
		BENERAIL.has(carrierRics) &&
		details.length &&
		clean(grid.read(8, 0, 72, 1))
	) {
		details[0] = details[0].replace(/\[/g, '<').replace(/\]/g, '>').replace(/%/g, '*');
	}

	const travelClass = clean(grid.read(6, 65, 8, 1));

	return {
		title: orNull(
			clean(grid.read(0, 12, 40, 3))
				.split('\n')
				.map(oneLine)
				// a check digit or count that lands here is not a title
				.filter((line) => /\p{L}/u.test(line))
				.join(' · ')
		),
		traveller: travellerName(clean(grid.read(0, 52, 20, 3)), issuerRics),
		carrierRics,
		// a class is a digit or two; anything longer in those cells is not one
		travelClass: travelClass.length <= 3 ? orNull(travelClass) : null,
		price: priceOf(clean(grid.read(13, 52, 20, 2))),
		validFrom: range?.[0] ?? null,
		validUntil: range?.[1] ?? null,
		trips,
		details
	};
}

/** RCT2 is the standard; Snälltåget and DSB write it RTC2. */
export const isRct2 = (standard: string) => standard === 'RCT2' || standard === 'RTC2';
