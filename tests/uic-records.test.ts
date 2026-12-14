// SPDX-FileCopyrightText: 2026 ave
// SPDX-License-Identifier: MIT OR EUPL-1.2

/**
 * UIC 918.3 records that are not covered elsewhere: the printed layout, and
 * the header flags including an issuer whose specimen bit cannot be trusted.
 * Envelopes are built by the test.
 */
import { describe, expect, it } from 'vitest';
import { parsePayload } from '../src/lib/tickets/parse.ts';
import { parseUic9183 } from '../src/lib/tickets/uic/envelope9183.ts';
import { headIssuedLocal, type HeadData } from '../src/lib/tickets/records/uhead.ts';
import type { LayoutData } from '../src/lib/tickets/records/utlay.ts';
import { uicEnvelope, uicHead, uicLayout, uicRecord } from './helpers/build.ts';

const head = (rics: number, flags: string) =>
	uicRecord('U_HEAD', 1, uicHead({ rics, flags, ticketId: 'TESTTICKET0001' }));

describe('U_HEAD flags', () => {
	it('reads the flag digit into named booleans', () => {
		// "1" is international, "4" is specimen, "6" is both agent and specimen
		const c = parsePayload(uicEnvelope(1080, head(1080, '1')));
		expect(c.kind).toBe('uic9183');
		if (c.kind !== 'uic9183') return;
		const data = c.envelope.records[0].data as HeadData;
		expect(data.flags.internationalTicket).toBe(true);
		expect(data.flags.specimen).toBe(false);
		expect(data.ticketId).toBe('TESTTICKET0001');
		expect(data.distributingRics).toBe(1080);
	});

	it('trusts the specimen bit for a normal issuer', () => {
		const c = parsePayload(uicEnvelope(1080, head(1080, '4')));
		expect(c.kind).toBe('uic9183');
		if (c.kind !== 'uic9183') return;
		const data = c.envelope.records[0].data as HeadData;
		expect(data.flags.specimen).toBe(true);
		expect(data.specimenSuspect).toBe(false);
	});

	it('distrusts it for issuers that set it on genuine tickets', () => {
		// NS home print tickets carry flags "6" on real tickets, so the
		// specimen bit alone must not mark them as specimens
		for (const rics of [1084, 1184]) {
			const c = parsePayload(uicEnvelope(rics, head(rics, '6')));
			expect(c.kind).toBe('uic9183');
			if (c.kind !== 'uic9183') return;
			const data = c.envelope.records[0].data as HeadData;
			expect(data.flags.specimen).toBe(true);
			expect(data.flags.editedByAgent).toBe(true);
			expect(data.specimenSuspect).toBe(true);
		}
	});
});

describe('U_HEAD issuing time', () => {
	const issued = (rics: number) => {
		const body = uicHead({ rics, issued: '15012024' + '0930' });
		const c = parsePayload(uicEnvelope(rics, uicRecord('U_HEAD', 1, body)));
		if (c.kind !== 'uic9183') throw new Error('not a 918.3 envelope');
		return c.envelope.records[0].data as HeadData;
	};

	it('reads a UTC issuer as an instant and shows it in its own zone', () => {
		const h = issued(1181);
		expect(h.issuedAt).toBe('2024-01-15T09:30:00Z');
		expect(headIssuedLocal(h)).toEqual({ local: '2024-01-15T10:30', zone: 'Europe/Vienna' });
	});

	it('keeps a local issuer as the wall clock it wrote', () => {
		const h = issued(1080);
		expect(h.issuedAt).toBe('2024-01-15T09:30');
		expect(headIssuedLocal(h)).toEqual({ local: '2024-01-15T09:30', zone: 'Europe/Berlin' });
	});

	it('does not name a zone for an issuer it does not know', () => {
		const h = issued(9999);
		expect(h.issuedZone).toBeNull();
		expect(headIssuedLocal(h)).toEqual({ local: '2024-01-15T09:30', zone: null });
	});
});

describe('U_TLAY printed layout', () => {
	const layout = uicLayout([
		{ line: 0, column: 0, text: 'Testland Ticket' },
		{ line: 2, column: 0, text: 'Musterstadt Hbf' },
		{ line: 3, column: 0, text: 'Beispielstadt Hbf' }
	]);

	it('parses the field grid', () => {
		const c = parsePayload(uicEnvelope(1080, uicRecord('U_TLAY', 1, layout)));
		expect(c.kind).toBe('uic9183');
		if (c.kind !== 'uic9183') return;
		const record = c.envelope.records.find((r) => r.kind === 'layout');
		expect(record?.error).toBeUndefined();
		const data = record?.data as LayoutData;
		expect(data.standard).toBe('RCT2');
		expect(data.fields).toHaveLength(3);
		expect(data.fields.map((f) => f.text)).toEqual([
			'Testland Ticket',
			'Musterstadt Hbf',
			'Beispielstadt Hbf'
		]);
		expect(data.fields[1].line).toBe(2);
	});

	it('keeps an issuer specific layout tag verbatim', () => {
		// DSB writes "RTC2" rather than "RCT2"; the tag is shown as found
		const odd = 'RTC2' + layout.slice(4);
		const c = parsePayload(uicEnvelope(1186, uicRecord('U_TLAY', 1, odd)));
		expect(c.kind).toBe('uic9183');
		if (c.kind !== 'uic9183') return;
		const data = c.envelope.records.find((r) => r.kind === 'layout')?.data as LayoutData;
		expect(data.standard).toBe('RTC2');
	});

	it('shifts columns for issuers that number them from one', () => {
		const normal = parsePayload(uicEnvelope(1080, uicRecord('U_TLAY', 1, layout)));
		const shifted = parsePayload(uicEnvelope(1084, uicRecord('U_TLAY', 1, layout)));
		if (normal.kind !== 'uic9183' || shifted.kind !== 'uic9183') return;
		const a = normal.envelope.records[0].data as LayoutData;
		const b = shifted.envelope.records[0].data as LayoutData;
		expect(b.fields[0].column).toBe(a.fields[0].column - 1);
	});

	it('shifts an RTC2 layout in an envelope that names no issuer', () => {
		const rtc2 = 'RTC2' + layout.slice(4);
		const column = (rics: number, body: string) => {
			const c = parsePayload(uicEnvelope(rics, uicRecord('U_TLAY', 1, body)));
			if (c.kind !== 'uic9183') throw new Error('not a 918.3 envelope');
			return (c.envelope.records[0].data as LayoutData).fields[0].column;
		};
		const base = column(1080, layout);
		expect(column(0, rtc2)).toBe(base - 1);
		// either half alone leaves the columns as written
		expect(column(0, layout)).toBe(base);
		expect(column(1186, rtc2)).toBe(base);
	});
});

describe('918.3 envelope', () => {
	it('splits several records out of one envelope', () => {
		const c = parsePayload(
			uicEnvelope(
				1080,
				head(1080, '0') + uicRecord('U_TLAY', 1, uicLayout([{ line: 0, column: 0, text: 'Hi' }]))
			)
		);
		expect(c.kind).toBe('uic9183');
		if (c.kind !== 'uic9183') return;
		expect(c.envelope.records.map((r) => r.id)).toEqual(['U_HEAD', 'U_TLAY']);
		expect(c.envelope.issuerRics).toBe(1080);
		expect(c.envelope.envelopeVersion).toBe(1);
	});

	it('reads a version 2 envelope, which has a longer signature', () => {
		const c = parsePayload(uicEnvelope(1080, head(1080, '0'), { version: 2 }));
		expect(c.kind).toBe('uic9183');
		if (c.kind !== 'uic9183') return;
		expect(c.envelope.envelopeVersion).toBe(2);
		expect(c.envelope.signature).toHaveLength(64);
	});

	it('keeps unknown records as raw bytes instead of failing', () => {
		const c = parsePayload(uicEnvelope(1080, uicRecord('XXXXXX', 1, 'whatever')));
		expect(c.kind).toBe('uic9183');
		if (c.kind !== 'uic9183') return;
		expect(c.envelope.records[0].kind).toBe('unknown');
		expect(c.envelope.records[0].raw).toHaveLength(8);
	});
});

describe('RICS issuer names', () => {
	it('names issuers it knows and leaves the rest numeric', async () => {
		const { ricsName } = await import('../src/lib/tickets/uic/rics.ts');
		const { loadIssuerNames } = await import('../src/lib/tickets/uic/rics.ts');
		const names = await loadIssuerNames();
		expect(ricsName(3213, names)).toMatch(/Hamburger Verkehrsverbund/);
		expect(ricsName(1073, names)).toBeTruthy();
		expect(ricsName('1073', names)).toBe(ricsName(1073, names));
		expect(ricsName(99999, names)).toBeNull();
		expect(ricsName(null, names)).toBeNull();
	});
});

describe('record framing', () => {
	it('refuses a record length shorter than its own header', () => {
		// a length of 0000 would leave the reader on the same record forever
		for (const length of ['0000', '0011', ' 012', '-012']) {
			const records = `U_TEST01${length}` + uicRecord('U_TEST', 1, 'x');
			expect(() => parseUic9183(uicEnvelope(1080, records)), length).toThrow(/malformed record header/);
		}
	});

	it('still reads a record whose length is exactly the header', () => {
		const env = parseUic9183(uicEnvelope(1080, uicRecord('U_TEST', 1, '')));
		expect(env.records.map((r) => r.id)).toEqual(['U_TEST']);
	});
});
