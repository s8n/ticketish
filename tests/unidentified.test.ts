// SPDX-FileCopyrightText: 2026 ave
// SPDX-License-Identifier: MIT OR EUPL-1.2

import { describe, expect, it } from 'vitest';
import { Bits } from '../src/lib/tickets/bits.ts';
import {
	rangeLabel,
	unidentifiedBits,
	unidentifiedBytes,
	unidentifiedChars,
	unidentifiedFields
} from '../src/lib/tickets/unidentified.ts';
import { describeYearlessDay, yearlessDay } from '../src/lib/tickets/dates.ts';

describe('unidentified ranges', () => {
	it('reads bits most significant first, sorted by where they start', () => {
		const f = unidentifiedBits(new Bits(new Uint8Array([0b1010_0000, 0xff])), [
			[8, 16, 'second'],
			[0, 4, 'first']
		]);
		expect(f.map((x) => [x.start, x.raw, x.value])).toEqual([
			[0, '1010', 10],
			[8, '11111111', 255]
		]);
	});

	it('gives bytes as hex with a value only where it fits in 32 bits', () => {
		const data = new Uint8Array([1, 2, 3, 4, 5]);
		const [short, long] = unidentifiedBytes(data, [
			[0, 2, ''],
			[0, 5, '']
		]);
		expect(short.raw).toBe('01 02');
		expect(short.value).toBe(258);
		expect(long.value).toBeNull();
	});

	it('takes text as it is and skips fields the payload does not have', () => {
		expect(unidentifiedChars('ABCDEF', [[2, 4, '']])[0].raw).toBe('CD');
		const f = unidentifiedFields(['a', '', 'c'], [
			[2, 'third'],
			[1, 'second'],
			[7, 'missing']
		]);
		expect(f.map((x) => x.raw)).toEqual(['', 'c']);
	});

	it('labels a range with its last position inclusive', () => {
		expect(rangeLabel({ unit: 'bit', start: 109, end: 110 })).toBe('Bit 109');
		expect(rangeLabel({ unit: 'byte', start: 5, end: 9 })).toBe('Bytes 5–8');
		expect(rangeLabel({ unit: 'field', start: 7, end: 8 })).toBe('Field 7');
	});
});

describe('yearless days', () => {
	it('keeps both readings where a leap day moves the date', () => {
		expect(describeYearlessDay(yearlessDay(80))).toBe('March 21st (March 20th on leap years)');
		expect(describeYearlessDay(yearlessDay(31))).toBe('January 31st');
		expect(describeYearlessDay(yearlessDay(366))).toBe('December 31st');
		expect(yearlessDay(0)).toBeNull();
	});
});
