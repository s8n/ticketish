// SPDX-FileCopyrightText: 2026 ave
// SPDX-License-Identifier: MIT OR EUPL-1.2

/**
 * DB's 0080VU record, which carries VDV product authorisations inside a UIC
 * 918.3 envelope. The record layout is built byte by byte from invented
 * values; the times use the same VDV compact encoding the VDV barcode tests
 * build with. What the product data means is checked against DB's published
 * Muster tickets.
 */
import { describe, expect, it } from 'vitest';
import '../src/lib/tickets/records/dbvu.ts';
import type { DbVuData } from '../src/lib/tickets/records/dbvu.ts';
import { parseRecord } from '../src/lib/tickets/registry.ts';
import { vdvDateTime } from './helpers/vdv.ts';
import { parsePayload } from '../src/lib/tickets/parse.ts';
import { publicFixture } from './helpers/fixtures.ts';
import { spatialRows } from '../src/lib/tickets/vdv/spatial.ts';
import DbVuView from '../src/lib/components/records/DbVuView.svelte';
import { renderedText } from './helpers/render.ts';

const be = (value: number, bytes: number) =>
	Array.from({ length: bytes }, (_, i) => (value >> (8 * (bytes - 1 - i))) & 0xff);

function vu(validFrom: Uint8Array, validTo: Uint8Array): DbVuData {
	const data = new Uint8Array([
		...[0, 0, 0, 0, 0], // the five bytes before the counts
		1, // travellers
		1, // products
		...be(12345, 4), // authorisation number
		...be(6100, 2), // KVP organisation
		...be(9999, 2), // product number
		...be(6100, 2), // PV organisation
		...validFrom,
		...validTo,
		...be(4900, 3), // price in cents
		...be(7, 4), // sequence number
		0 // no product data
	]);
	const parsed = parseRecord({ id: '0080VU', version: 1, data, utf8Length: false }, {});
	expect(parsed.kind).not.toBe('unknown');
	return parsed.data as DbVuData;
}

describe('0080VU', () => {
	it('reads the validity with seconds in two second steps', () => {
		const [p] = vu(vdvDateTime(2026, 3, 1, 8, 15, 46), vdvDateTime(2026, 3, 31, 23, 59, 58)).products;
		expect(p.validFrom).toBe('2026-03-01T08:15:46');
		expect(p.validTo).toBe('2026-03-31T23:59:58');
		expect(p.price).toBe(4900);
	});

	it('reads an hour past 23 as the small hours of the next day', () => {
		const [p] = vu(vdvDateTime(2026, 3, 1, 0, 0), vdvDateTime(2026, 3, 31, 27, 0)).products;
		expect(p.validTo).toBe('2026-04-01T03:00:00');
	});

	it('reads an all-zero time as none given', () => {
		const [p] = vu(vdvDateTime(2026, 3, 1, 0, 0), new Uint8Array(4)).products;
		expect(p.validTo).toBeNull();
	});
});

/** The 0080VU record of one of DB's published Muster tickets. */
async function musterVu(name: string): Promise<DbVuData> {
	const parsed = (await parsePayload(publicFixture(name))) as {
		envelope?: { records: { id: string; data: unknown }[] };
	};
	const record = parsed.envelope?.records.find((r) => r.id === '0080VU');
	expect(record).toBeDefined();
	return record!.data as DbVuData;
}

describe('0080VU product data', () => {
	it("reads a City-Ticket's area as the DB station it is sold for", async () => {
		const [p] = (await musterVu('muster-918-3-city-ticket.bin')).products;
		const element = p.elements.find((e) => e.tag === 0xdc);
		// named by the table the VDV barcode reads its elements with
		expect(element?.name).toBe('Spatial validity');
		const spatial = element?.spatial;
		expect(spatial).toMatchObject({ variant: 'D', orgId: 6262, points: [8003200] });
		const rows = spatialRows(spatial!, p.pvOrgId);
		expect(rows).toContainEqual({ label: 'Valid in (DB station, IBNR)', value: '8003200' });
	});

	it("reads a Länder-Ticket's Land big-endian", async () => {
		const cases: [string, string][] = [
			['muster-918-3-quer-durchs-land-ticket.bin', 'Deutschland (1)'],
			['muster-918-9-l-nderticket-bayern-nacht.bin', 'Bayern (3)'],
			['muster-918-9-l-nderticket-rheinland-pfalz.bin', 'Rheinland-Pfalz (12)'],
			['muster-918-9-l-nderticket-saarland.bin', 'Saarland (13)'],
			['muster-918-9-l-nderticket-sachsen-anhalt.bin', 'Sachsen-Anhalt (15)'],
			['muster-918-3-schleswig-holstein-ticket.bin', 'Schleswig-Holstein (16)'],
			['muster-918-9-l-nderticket-th-ringen.bin', 'Thüringen (17)']
		];
		for (const [name, land] of cases) {
			const [p] = (await musterVu(name)).products;
			const spatial = p.elements.find((e) => e.tag === 0xdc)?.spatial;
			expect(spatial?.orgId, name).toBe(5000);
			expect(spatialRows(spatial!, p.pvOrgId), name).toContainEqual({
				label: 'Valid in (Land)',
				value: land
			});
		}
	});

	it('shows the product, its organisations, sequence number and area', async () => {
		const data = await musterVu('muster-918-3-city-ticket.bin');
		const body = renderedText(DbVuView, { data });
		expect(body).toContain('Sequence number');
		expect(body).toContain(String(data.products[0].sequenceNumber));
		expect(body).toContain('Spatial validity');
		expect(body).toContain('8003200');
		// the product table loads on demand, so a server render has the number
		expect(body).toContain('#2000');
	});
});
