// SPDX-FileCopyrightText: 2026 ave
// SPDX-License-Identifier: MIT OR EUPL-1.2

/**
 * OeBB issuer record 118199: a JSON validity window keyed with German
 * initials, V for "von" and B for "bis", stored as UTC YYMMDDHHMM.
 *
 * The payload here is built by the test rather than taken from a real
 * ticket, so the dates and the ticket id are invented.
 */
import { describe, expect, it } from 'vitest';
import { uicEnvelope, uicRecord } from './helpers/build.ts';
import { parsePayload } from '../src/lib/tickets/parse.ts';
import { fmtVienna, isEmptyOebb, type OebbRecord } from '../src/lib/tickets/records/oebb.ts';

const VALIDITY = '{"B":"2405120730","V":"2405110730"}';

describe('OeBB validity record', () => {
	const payload = uicEnvelope(1181, uicRecord('118199', 1, VALIDITY));
	const container = parsePayload(payload);

	it('is recognised as a UIC 918.3 ticket carrying the record', () => {
		expect(container.kind).toBe('uic9183');
		if (container.kind !== 'uic9183') return;
		expect(container.envelope.issuerRics).toBe(1181);
		expect(container.envelope.records.map((r) => r.id)).toContain('118199');
	});

	it('reads von and bis as UTC timestamps', () => {
		expect(container.kind).toBe('uic9183');
		if (container.kind !== 'uic9183') return;
		const parsed = container.envelope.records.find((r) => r.kind === 'oebb');
		expect(parsed?.error).toBeUndefined();
		const data = parsed?.data as OebbRecord;
		expect(data.validFrom).toBe('2024-05-11T07:30:00Z');
		expect(data.validUntil).toBe('2024-05-12T07:30:00Z');
		expect(data.extra).toEqual({});
	});

	it('keeps unknown keys instead of dropping them', () => {
		const withExtra = parsePayload(
			uicEnvelope(1181, uicRecord('118199', 1, '{"V":"2405110730","B":"2405120730","X":"7"}'))
		);
		expect(withExtra.kind).toBe('uic9183');
		if (withExtra.kind !== 'uic9183') return;
		const data = withExtra.envelope.records.find((r) => r.kind === 'oebb')?.data as OebbRecord;
		expect(data.extra).toEqual({ X: '7' });
	});

	it('splits Z into trains and carriages', () => {
		const withTrains = parsePayload(
			uicEnvelope(1181, uicRecord('118199', 1, '{"V":"2405110730","Z":"123:45;678"}'))
		);
		if (withTrains.kind !== 'uic9183') throw new Error('not a 918.3 envelope');
		const data = withTrains.envelope.records.find((r) => r.kind === 'oebb')?.data as OebbRecord;
		expect(data.trains).toEqual([
			{ train: '123', carriage: '45', rest: null },
			{ train: '678', carriage: null, rest: null }
		]);
		expect(data.extra).toEqual({});
		expect(isEmptyOebb({ validFrom: null, validUntil: null, trains: data.trains, extra: {} })).toBe(
			false
		);
	});

	it('parses a bare "{}" as an empty record rather than failing', () => {
		const bare = parsePayload(uicEnvelope(1181, uicRecord('118199', 1, '{}')));
		expect(bare.kind).toBe('uic9183');
		if (bare.kind !== 'uic9183') return;
		const parsed = bare.envelope.records.find((r) => r.kind === 'oebb');
		expect(parsed?.error).toBeUndefined();

		const data = parsed?.data as OebbRecord;
		expect(data).toEqual({ validFrom: null, validUntil: null, trains: [], extra: {} });
		// the view says so instead of leaving a gap above the raw record
		expect(isEmptyOebb(data)).toBe(true);
	});

	it('does not call a record empty when it carried anything at all', () => {
		expect(isEmptyOebb({ validFrom: '2024-05-11T07:30:00Z', validUntil: null, trains: [], extra: {} })).toBe(
			false
		);
		expect(isEmptyOebb({ validFrom: null, validUntil: '2024-05-12T07:30:00Z', trains: [], extra: {} })).toBe(
			false
		);
		// an unknown key is still something worth showing
		expect(isEmptyOebb({ validFrom: null, validUntil: null, trains: [], extra: { X: '7' } })).toBe(false);
	});

	it('shows Austrian local time, an hour ahead of stored UTC in winter', () => {
		expect(fmtVienna('2024-01-15T09:30:00Z')).toContain('10:30');
		expect(fmtVienna('2024-01-15T09:30:00Z')).toContain('15.01.2024');
		expect(fmtVienna(null)).toBeNull();
	});
});
