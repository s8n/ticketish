// SPDX-FileCopyrightText: 2026 ave
// SPDX-License-Identifier: MIT OR EUPL-1.2

/** End-to-end envelope parsing over all fixture payloads. */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parsePayload } from '../src/lib/tickets/parse.ts';
import { summarizeFcb, type FcbTicket } from '../src/lib/tickets/model.ts';
import type { FlexData } from '../src/lib/tickets/records/uflex.ts';
import { uicEnvelope, uicHead, uicRecord } from './helpers/build.ts';
import { publicFixtureNames } from './helpers/fixtures.ts';

const FIXTURES = fileURLToPath(new URL('./fixtures', import.meta.url));

function loadCases() {
	const cases = [];
	// Only the published DB specimen tickets: real tickets never go in tests.
	for (const sub of ['public']) {
		const dir = join(FIXTURES, sub);
		for (const f of publicFixtureNames()) {
			if (!f.endsWith('.bin')) continue;
			const expected = JSON.parse(
				readFileSync(join(dir, f.replace('.bin', '.expected.json')), 'utf8')
			);
			cases.push({
				name: f.replace('.bin', ''),
				payload: new Uint8Array(readFileSync(join(dir, f))),
				expected
			});
		}
	}
	return cases;
}

const cases = loadCases();

describe('envelope parsing', () => {
	it.each(cases)('parses $name consistently with ground truth', ({ payload, expected }) => {
		const container = parsePayload(payload);
		if (expected.format === '918.3') {
			expect(container.kind).toBe('uic9183');
			if (container.kind !== 'uic9183') return;
			expect(container.envelope.issuerRics).toBe(parseInt(expected.rics, 10));
			expect(container.envelope.records.map((r) => r.id)).toEqual(
				expected.records.map((r: { id: string }) => r.id)
			);
			for (const rec of container.envelope.records) {
				expect(rec.error, `record ${rec.id} error`).toBeUndefined();
				expect(rec.kind, `record ${rec.id} unparsed`).not.toBe('unknown');
			}
		} else if (expected.format?.startsWith('dosipas')) {
			expect(container.kind).toBe('dosipas');
			if (container.kind !== 'dosipas') return;
			expect(container.envelope.records.length).toBe(expected.records.length);
			for (const rec of container.envelope.records) {
				expect(rec.error, `record ${rec.id} error`).toBeUndefined();
			}
		} else if (
			['swisspass', 'rsp6', 'vdv', 'ssb', 'renfe', 'ssb1', 'tcdd', 'trenitalia'].includes(
				expected.format
			)
		) {
			expect(container.kind).toBe(expected.format);
		} else {
			// non-UIC payloads (e.g. plain-text QR codes) fall back to text
			expect(container.kind).toBe('text');
		}
	});

	it('deciphers the Zugbindung of the Super Sparpreis sample', () => {
		const c = cases.find((c) => c.name === 'muster-918-9-fv-supersparpreis');
		if (!c) throw new Error('the Super Sparpreis specimen is missing');
		const container = parsePayload(c.payload);
		expect(container.kind).toBe('uic9183');
		if (container.kind !== 'uic9183') return;
		const flex = container.envelope.records.find((r) => r.kind === 'flex');
		expect(flex).toBeDefined();
		const ticket = (flex!.data as FlexData).ticket as FcbTicket;

		// issuing date 2025 day 92 (2025-04-02); travelDate +3 → 2025-04-05, 719 min → 11:59
		const docs = summarizeFcb(ticket);
		expect(docs).toHaveLength(1);
		expect(docs[0].type).toBe('openTicket');
		const bindings = docs[0].trainBindings;
		expect(bindings).toEqual([
			{
				train: 'ICE573',
				departureDate: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
				departureTime: '11:59',
				fromStation: 'Mannheim',
				toStation: 'Reutlingen'
			}
		]);
		const issuedYear = ticket.issuingDetail.issuingYear;
		const expectedDate = new Date(Date.UTC(issuedYear, 0, ticket.issuingDetail.issuingDay + 3));
		expect(bindings[0].departureDate).toBe(expectedDate.toISOString().slice(0, 10));
	});

	it('binds the return trains of a ticket that includes the way back', () => {
		const c = cases.find((c) => c.name === 'muster-918-9-fv-supersparpreissenior-inklr-ckfahrt');
		if (!c) throw new Error('the Super Sparpreis Senior return specimen is missing');
		const container = parsePayload(c.payload);
		if (container.kind !== 'uic9183') throw new Error('not a 918.3 envelope');
		const flex = container.envelope.records.find((r) => r.kind === 'flex');
		const ticket = (flex!.data as FlexData).ticket as FcbTicket;
		const issuing = ticket.issuingDetail;

		const [doc] = summarizeFcb(ticket);
		expect(doc.returnBindings).toHaveLength(1);
		const [back] = doc.returnBindings;
		// the return description comes with the document's code table
		expect(doc.returnDocument).toEqual({
			...doc.data.returnDescription,
			stationCodeTable: doc.data.stationCodeTable
		});
		// a return trainLink without stations of its own runs the return's
		// route, which is the outbound one turned round
		expect(back.fromStation).toBe(doc.data.toStationNameUTF8);
		expect(back.toStation).toBe(doc.data.fromStationNameUTF8);
		// and its travel date counts from the issuing date, as the outbound's does
		const link = doc.data.returnDescription!.validReturnRegion![0].value as { travelDate: number };
		const expected = new Date(Date.UTC(issuing.issuingYear, 0, issuing.issuingDay + link.travelDate));
		expect(back.departureDate).toBe(expected.toISOString().slice(0, 10));
	});
});

describe('splitting a 918.3 record stream', () => {
	const read = (records: string) => {
		const c = parsePayload(uicEnvelope(1080, records));
		if (c.kind !== 'uic9183') throw new Error('not a 918.3 envelope');
		return c.envelope.records;
	};
	const head = uicRecord('U_HEAD', 1, uicHead());

	it('finds the record after one whose length counts characters', () => {
		// uicRecord counts characters, and each umlaut is two bytes
		const records = read(uicRecord('1080XX', 1, 'Köln nach Münster') + head);
		expect(records.map((r) => r.id)).toEqual(['1080XX', 'U_HEAD']);
		expect(new TextDecoder().decode(records[0].raw)).toBe('Köln nach Münster');
		expect(records[1].error).toBeUndefined();
	});

	it('keeps the records before one it cannot frame', () => {
		const records = read(head + 'not a record header');
		expect(records[0].kind).toBe('head');
		expect(records).toHaveLength(2);
		expect(records[1].error).toMatch(/malformed record header/);
		expect(new TextDecoder().decode(records[1].raw)).toBe('not a record header');
	});

	it('still refuses a payload with no record in it at all', () => {
		expect(() => read('not a record header')).toThrow(/malformed record header/);
	});
});
