// SPDX-FileCopyrightText: 2026 ave
// SPDX-License-Identifier: MIT OR EUPL-1.2

/** SSB1 tickets as passes, built by helpers/ssb1.ts from invented values. */
import { describe, expect, it } from 'vitest';
import { parseSsb1 } from '../src/lib/tickets/ssb/ssb1.ts';
import { loadIssuerNames, ricsName } from '../src/lib/tickets/uic/rics.ts';
import type { ParsedTicket } from '../src/lib/tickets/types.ts';
import { hasMapping, previewFields, tripFor } from '../src/lib/wallet/trip.ts';
import { buildSsb1 } from './helpers/ssb1.ts';

function ticket(parts: Parameters<typeof buildSsb1>[0] = {}): ParsedTicket {
	const raw = buildSsb1(parts);
	return {
		id: 'test',
		source: { kind: 'raw' },
		raw,
		container: { kind: 'ssb1', ticket: parseSsb1(raw) },
		scannedAt: 0
	};
}

describe('an SSB1 ticket', () => {
	it('has a mapping', () => {
		expect(hasMapping({ kind: 'ssb1' } as never)).toBe(true);
	});

	it('is a journey on a train, dated by the day and issued under its RICS code', async () => {
		const trip = (await tripFor(ticket()))!;
		expect(trip.shape).toBe('journey');
		expect(trip.issuer).toBe(ricsName(10, await loadIssuerNames()) ?? 'RICS 10');
		expect(trip.operator).toEqual({ scheme: 'rics', code: 10 });
		expect(trip.from).toBe('AAA');
		expect(trip.to).toBe('BBB');
		expect(trip.train).toBe('42');
		expect(trip.coach).toBe('2');
		expect(trip.seat).toBe('24');
		expect(trip.travelClass).toBe('2nd class');
	});

	it('carries no date, since the day has no year to place it in', async () => {
		const trip = (await tripFor(ticket({ validFromDay: 106 })))!;
		// nothing a relevant date or an expiry could be built from
		expect(trip.departure).toBeUndefined();
		expect(trip.validFrom).toBeUndefined();
		expect(trip.validUntil).toBeUndefined();
		expect(previewFields(trip)).toContainEqual({
			label: 'Travel day',
			value: 'April 16th (April 15th on leap years)'
		});
	});

	it('puts the half hour slot on the back rather than claiming a time', async () => {
		const trip = (await tripFor(ticket()))!;
		expect(previewFields(trip)).toContainEqual({ label: 'Departs', value: 'between 14:00 and 14:29' });
	});

	it('names a station given as a UIC code from the table', async () => {
		const trip = (await tripFor(ticket({ departureUic: 1000001 })))!;
		expect(trip.from).toBe('Helsinki asema');
	});

	it('gives the validity window as days without a train', async () => {
		const trip = (await tripFor(ticket({ train: 0, validUntilDay: 110 })))!;
		expect(trip.departure).toBeUndefined();
		const fields = previewFields(trip);
		expect(fields).toContainEqual({ label: 'Valid from', value: 'April 16th (April 15th on leap years)' });
		expect(fields).toContainEqual({ label: 'Valid until', value: 'April 20th (April 19th on leap years)' });
	});
});
