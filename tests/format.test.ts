// SPDX-FileCopyrightText: 2026 ave
// SPDX-License-Identifier: MIT OR EUPL-1.2

/** Display formatting shared by the views. */
import { describe, expect, it } from 'vitest';
import { digitClassLabel, fmtDuration, fmtSequence, fmtPlace, fmtStamp, fmtTravellers, routeCodes, withCode } from '../src/lib/tickets/format.ts';

describe('fmtStamp', () => {
	it('shows an instant as the wall clock in the zone given', () => {
		// 09:00 UTC in January is 10:00 in Stockholm, and 12:00 in July
		expect(fmtStamp('2030-01-01T09:00:00Z', 'Europe/Stockholm')).toBe('01.01.2030 10:00');
		expect(fmtStamp('2030-07-01T10:00:00Z', 'Europe/Stockholm')).toBe('01.07.2030 12:00');
		expect(fmtStamp('2030-07-01T12:00:00+02:00', 'Europe/Stockholm')).toBe('01.07.2030 12:00');
	});

	it('shows a wall clock with no zone as written', () => {
		expect(fmtStamp('2030-01-01T09:00', 'Europe/Stockholm')).toBe('01.01.2030 09:00');
	});

	it('shows the placeholder for nothing', () => {
		expect(fmtStamp(null, 'Europe/Stockholm')).toBe('–');
	});
});

describe('withCode', () => {
	it('puts the code after a name', () => {
		expect(withCode('Somewhere', 12)).toBe('Somewhere (12)');
		expect(withCode('Some Air', 'XY')).toBe('Some Air (XY)');
	});

	it('shows the code alone, or the caller\'s wording, without a name', () => {
		expect(withCode(null, 12)).toBe('12');
		expect(withCode(undefined, 12, 'type 12')).toBe('type 12');
	});
});

describe('fmtDuration', () => {
	it('splits minutes into days, hours and minutes, leaving out the empty ones', () => {
		expect(fmtDuration(90)).toBe('1 hour 30 minutes');
		expect(fmtDuration(1440 + 120)).toBe('1 day 2 hours');
		expect(fmtDuration(1)).toBe('1 minute');
		expect(fmtDuration(0)).toBe('0 minutes');
	});

	it('shows parts as given', () => {
		expect(fmtDuration({ minutes: 90 })).toBe('90 minutes');
		expect(fmtDuration({ months: 1, days: 2 })).toBe('1 month 2 days');
	});
});

describe('fmtSequence', () => {
	it('places a ticket among several', () => {
		expect(fmtSequence(2, 3)).toBe('2 of 3');
	});

	it('says nothing for a lone ticket or a missing count', () => {
		expect(fmtSequence(1, 1)).toBeNull();
		expect(fmtSequence(0, 3)).toBeNull();
		expect(fmtSequence(null, 3)).toBeNull();
		expect(fmtSequence(1, undefined)).toBeNull();
	});
});

describe('digitClassLabel', () => {
	it('names first and second class', () => {
		expect(digitClassLabel('1')).toBe('1st class');
		expect(digitClassLabel(2)).toBe('2nd class');
		expect(digitClassLabel(' 2 ')).toBe('2nd class');
	});

	it('shows anything else as printed, and nothing for a blank', () => {
		expect(digitClassLabel('H')).toBe('H');
		expect(digitClassLabel('3')).toBe('3');
		expect(digitClassLabel(' ')).toBeNull();
		expect(digitClassLabel(null)).toBeNull();
	});
});

describe('routeCodes', () => {
	it('keeps the codes once a name has replaced either end', () => {
		expect(routeCodes(['AAA', 'Aville'], ['BBB', 'BBB'])).toBe('AAA → BBB');
	});

	it('says nothing while the route line still shows the codes', () => {
		expect(routeCodes(['AAA', 'AAA'], ['BBB', 'BBB'])).toBeNull();
	});
});

describe('fmtTravellers', () => {
	it('counts adults and children', () => {
		expect(fmtTravellers(2, 1)).toBe('2 adults, 1 child');
		expect(fmtTravellers(1, 0)).toBe('1 adult');
		expect(fmtTravellers(0, 3)).toBe('3 children');
	});

	it('says nothing where it counts nobody', () => {
		expect(fmtTravellers(0, 0)).toBeNull();
		expect(fmtTravellers(null, undefined)).toBeNull();
	});
});

describe('fmtPlace', () => {
	it('gives coach and seat, either alone', () => {
		expect(fmtPlace('5', '12')).toBe('coach 5 · seat 12');
		expect(fmtPlace(null, 12)).toBe('seat 12');
		expect(fmtPlace(3, '', 'car')).toBe('car 3');
	});

	it('says nothing where it names neither', () => {
		expect(fmtPlace('', null)).toBeNull();
	});
});
