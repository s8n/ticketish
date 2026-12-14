// SPDX-FileCopyrightText: 2026 ave
// SPDX-License-Identifier: MIT OR EUPL-1.2

/**
 * Reading an RCT2 grid back into a route, times, class and price, for the
 * issuers whose barcodes carry nothing else. Every layout is built here, with
 * made up stations, names and fares.
 */
import { describe, expect, it } from 'vitest';
import { parsePayload } from '../src/lib/tickets/parse.ts';
import { fieldLines, readRct2 } from '../src/lib/tickets/records/rct2.ts';
import type { LayoutData, LayoutField } from '../src/lib/tickets/records/utlay.ts';
import { uicEnvelope, uicHead, uicLayout, uicRecord } from './helpers/build.ts';

type Field = { line: number; column: number; text: string; width?: number; height?: number };

/** The layout as an issuer's barcode carries it, parsed the whole way through. */
function layoutOf(issuer: number, fields: Field[], standard = 'RCT2'): LayoutData {
	const c = parsePayload(
		uicEnvelope(
			issuer,
			uicRecord('U_HEAD', 1, uicHead({ rics: issuer })) +
				uicRecord('U_TLAY', 1, uicLayout(fields, standard))
		)
	);
	if (c.kind !== 'uic9183') throw new Error(c.kind);
	return c.envelope.records.find((r) => r.kind === 'layout')!.data as LayoutData;
}

/** Fields at RCT2 positions, written one column right for the issuers that count from one. */
const oneIndexed = (fields: Field[]) => fields.map((f) => ({ ...f, column: f.column + 1 }));

const field = (line: number, column: number, text: string, width = text.length): LayoutField => ({
	line,
	column,
	height: 1,
	width,
	bold: false,
	italic: false,
	smallFont: false,
	text
});

describe('RCT2 grid', () => {
	it('reads a Benerail ticket from the standard areas', () => {
		const data = layoutOf(
			1088,
			oneIndexed([
				{ line: 0, column: 18, text: 'TICKET' },
				{ line: 2, column: 18, text: 'TESTEXPRESS' },
				{ line: 0, column: 52, text: 'TESTER ALEX' },
				{ line: 1, column: 52, text: '01 ADULT' },
				{ line: 2, column: 1, text: 'CIV' },
				{ line: 2, column: 5, text: '1088' },
				{ line: 6, column: 1, text: '03.04' },
				{ line: 6, column: 7, text: '09:15' },
				{ line: 6, column: 13, text: 'MUSTERSTADT' },
				{ line: 6, column: 34, text: 'BEISPIELDORF' },
				{ line: 6, column: 52, text: '03.04' },
				{ line: 6, column: 58, text: '10:40' },
				{ line: 6, column: 67, text: '1' },
				{ line: 8, column: 1, text: 'VIA [1088]MUSTERSTADT%BEISPIELDORF' },
				{ line: 13, column: 52, text: 'Prijs' },
				{ line: 13, column: 58, text: 'EUR ****12.50' },
				{ line: 14, column: 60, text: '********' }
			])
		);
		const s = data.rct2!;
		expect(s.title).toBe('TICKET · TESTEXPRESS');
		expect(s.traveller).toBe('TESTER ALEX');
		expect(s.carrierRics).toBe(1088);
		expect(s.travelClass).toBe('1');
		expect(s.price).toBe('EUR 12.50');
		expect(s.details).toEqual(['VIA <1088>MUSTERSTADT*BEISPIELDORF']);
		// nothing on the ticket gives the year, so none is given
		expect(s.trips).toEqual([
			{
				from: 'MUSTERSTADT',
				to: 'BEISPIELDORF',
				departure: { date: null, monthDay: { month: 4, day: 3 }, time: '09:15' },
				arrival: { date: null, monthDay: { month: 4, day: 3 }, time: '10:40' }
			}
		]);
	});

	it('reads the NS date and time run and the NS validity line', () => {
		const s = layoutOf(
			1084,
			oneIndexed([
				{ line: 0, column: 18, text: 'Enkele reis' },
				{ line: 0, column: 52, text: 'Tester A.' },
				{ line: 3, column: 0, text: 'VALID FROM 02/03/2031 TO 04/03/2031' },
				{ line: 6, column: 1, text: '0203311405' },
				{ line: 6, column: 12, text: 'Musterstad C.' },
				{ line: 6, column: 33, text: 'Voorbeeld' },
				{ line: 6, column: 52, text: '0203311530' },
				{ line: 7, column: 12, text: '*' },
				{ line: 7, column: 33, text: '*' },
				{ line: 13, column: 56, text: 'EUR 7.10' }
			])
		).rct2!;
		expect(s.traveller).toBe('Tester A.');
		expect(s.validFrom).toBe('2031-03-02');
		expect(s.validUntil).toBe('2031-03-04');
		expect(s.price).toBe('EUR 7.10');
		// the starred second row is no trip
		expect(s.trips).toHaveLength(1);
		expect(s.trips[0].departure).toEqual({ date: '2031-03-02', monthDay: null, time: '14:05' });
		expect(s.trips[0].arrival).toEqual({ date: '2031-03-02', monthDay: null, time: '15:30' });
	});

	it('dates a trip by the year line, into the next year past midnight on 31 December', () => {
		const s = layoutOf(1182, [
			{ line: 0, column: 18, text: 'Fahrkarte' },
			{ line: 3, column: 1, text: '2031' },
			{ line: 6, column: 1, text: '31.12' },
			{ line: 6, column: 7, text: '23.30' },
			{ line: 6, column: 52, text: '01.01' },
			{ line: 6, column: 58, text: '00.40' },
			{ line: 13, column: 52, text: 'EUR' },
			{ line: 13, column: 56, text: '4,20' },
			{ line: 14, column: 52, text: 'Testcard' }
		]).rct2!;
		expect(s.trips[0].departure).toEqual({ date: '2031-12-31', monthDay: null, time: '23:30' });
		expect(s.trips[0].arrival).toEqual({ date: '2032-01-01', monthDay: null, time: '00:40' });
		expect(s.trips[0].from).toBeNull();
		expect(s.price).toBe('EUR 4,20');
		// an issuer not known to print a name there gets none
		expect(s.traveller).toBeNull();
	});

	it('dates a trip by the validity range where it falls in one year of it', () => {
		const s = readRct2([
			field(3, 1, '30.12.2031TO02.01.2032'),
			field(6, 1, '01/01'),
			field(6, 7, '06:00'),
			field(6, 13, 'Testby'),
			field(6, 34, 'Provstad'),
			field(6, 30, '->')
		]);
		expect(s.validFrom).toBe('2031-12-30');
		expect(s.trips[0]).toEqual({
			from: 'Testby',
			to: 'Provstad',
			departure: { date: '2032-01-01', monthDay: null, time: '06:00' },
			arrival: null
		});
	});

	it('reads the Snälltåget spelling of the standard', () => {
		expect(layoutOf(1080, [{ line: 0, column: 18, text: 'Testbiljett' }], 'RTC2').rct2?.title).toBe(
			'Testbiljett'
		);
	});

	it('swaps the Benerail brackets in row 8 alone', () => {
		const s = layoutOf(
			1088,
			oneIndexed([
				{ line: 2, column: 5, text: '1088' },
				{ line: 9, column: 1, text: 'SEAT [12]' },
				{ line: 10, column: 1, text: '100% TEST' }
			])
		).rct2!;
		expect(s.details).toEqual(['SEAT [12]', '100% TEST']);
	});

	it('reads the trips of an RTC2 layout in an envelope that names no issuer', () => {
		// the columns count from one there, so each field is written one right
		const s = layoutOf(
			0,
			oneIndexed([
				{ line: 0, column: 18, text: 'Testbiljett' },
				{ line: 6, column: 1, text: '05.06' },
				{ line: 6, column: 7, text: '08:10' },
				{ line: 6, column: 13, text: 'Provstad C' },
				{ line: 6, column: 34, text: 'Testby' },
				{ line: 6, column: 52, text: '05.06' },
				{ line: 6, column: 58, text: '11:45' }
			]),
			'RTC2'
		).rct2!;
		expect(s.trips[0]).toEqual({
			from: 'Provstad C',
			to: 'Testby',
			departure: { date: null, monthDay: { month: 6, day: 5 }, time: '08:10' },
			arrival: { date: null, monthDay: { month: 6, day: 5 }, time: '11:45' }
		});
	});

	it('reads a field only in the area it starts in', () => {
		// a title written from column 1 runs into the RCT2 title area, which
		// would otherwise read as the tail of it
		const s = readRct2([field(0, 1, 'Testkarte Tageskarte Vollpreis'), field(13, 52, 'EUR 3,00')]);
		expect(s.title).toBeNull();
		expect(s.price).toBe('EUR 3,00');
	});

	it('keeps a class to a digit or two', () => {
		expect(readRct2([field(6, 65, '2')]).travelClass).toBe('2');
		expect(readRct2([field(6, 66, 'Flexibel')]).travelClass).toBeNull();
	});

	it('wraps a field without line breaks at its width', () => {
		expect(fieldLines({ text: 'abcdefg', width: 3 })).toEqual(['abc', 'def', 'g']);
		expect(fieldLines({ text: 'ab\ncdefg', width: 3 })).toEqual(['ab', 'cdefg']);
		// the price area is on rows 13 and 14, so the second row is reached by wrapping
		const s = readRct2([field(13, 52, 'EUR 5,00Testcard', 8)]);
		expect(s.price).toBe('EUR 5,00');
	});

	it('leaves other layout standards alone', () => {
		expect(layoutOf(1080, [{ line: 0, column: 18, text: 'Ticket' }], 'PLAI').rct2).toBeNull();
	});
});
