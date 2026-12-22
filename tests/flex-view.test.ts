// SPDX-FileCopyrightText: 2026 ave
// SPDX-License-Identifier: MIT OR EUPL-1.2

/**
 * The FCB view shows what the decoder reads beyond the route and the trains:
 * included add-ons, zones, extensions, tariff ages and the time of issue.
 * Rendered server side from DB's Muster specimens, whose text is enough to
 * see that a field reached the page.
 */
import { describe, expect, it } from 'vitest';
import FlexView from '../src/lib/components/records/FlexView.svelte';
import { parsePayload } from '../src/lib/tickets/parse.ts';
import type { FlexData } from '../src/lib/tickets/records/uflex.ts';
import { publicFixture } from './helpers/fixtures.ts';
import { renderedText } from './helpers/render.ts';

function text(name: string): string {
	const c = parsePayload(publicFixture(name));
	if (c.kind !== 'uic9183') throw new Error('not a 918.3 envelope');
	const flex = c.envelope.records.find((r) => r.kind === 'flex');
	// the decoded data tree at the foot repeats every field, so leave it out
	return renderedText(FlexView, { data: flex!.data as FlexData }, { dropDetails: true });
}

describe('the FCB view', () => {
	it('shows an included add-on with its zone and validity', () => {
		const body = text('muster-918-9-deutschland-ticket.bin');
		expect(body).toContain('Included add-on');
		expect(body).toMatch(/Valid in Zone: VDV5000, zone 1/);
	});

	it('shows the time of issue as UTC', () => {
		expect(text('muster-918-9-deutschland-ticket.bin')).toMatch(/Issued \d\d\.\d\d\.\d{4} \d\d:\d\d UTC/);
	});

	it('shows a bilateral extension as the text it carries', () => {
		expect(text('muster-918-9-bahncard-25.bin')).toMatch(/EXTENSION-1080 \{"kartenId":/);
	});

	it('shows a tariff age band and the carriers of an open ticket', () => {
		const body = text('muster-918-9-cityticket-international.bin');
		expect(body).toMatch(/aged \d+ to \d+/);
		// the open ticket's carrierNum, which is not an included carrier
		expect(body).toContain('Carrier ');
	});

	it('shows the way back of a ticket that includes it', () => {
		const body = text('muster-918-9-fv-supersparpreis-3erw-inklr-ckfahrt.bin');
		expect(body).toContain('Return Rosenheim to Hamburg');
		expect(body).toContain('ICE1120');
	});
});

describe('the FCB view of a built ticket', () => {
	const view = (type: string, value: object, fcbVersion = 3, traveler: object[] = []) =>
		renderedText(
			FlexView,
			{
				data: {
					fcbVersion,
					ticket: {
						issuingDetail: { issuingYear: 2026, issuingDay: 100 },
						travelerDetail: { traveler },
						transportDocument: [{ ticket: { __choice__: type, value } }]
					}
				} as unknown as FlexData
			},
			{ dropDetails: true }
		);

	it('shows a seat however the ticket writes it', () => {
		const place = (places: object) => view('reservation', { trainNum: 1, places });
		expect(place({ coach: '7', placeString: '41-44' })).toContain('coach 7 · seat 41-44');
		expect(place({ coach: '7', placeNum: [41, 42] })).toContain('coach 7 · seat 41, 42');
		expect(place({ coach: '7', placeIA5: ['41A'], placeNum: [42] })).toContain('seat 41A, 42');
	});

	it('reads a birth date given as a day of the year, as FCB 1 does', () => {
		const born = (t: object) => view('openTicket', {}, 13, [{ lastName: 'Test', ...t }]);
		expect(born({ yearOfBirth: 1990, dayOfBirth: 32 })).toContain('Born 01.02.1990');
		expect(born({ yearOfBirth: 1990 })).toContain('Born 1990');
	});

	it("counts an FCB 1 open ticket's activated days from one", () => {
		const days = { validFromDay: 0, validUntilDay: 5, activatedDay: [1, 3] };
		expect(view('openTicket', days, 13)).toContain('Activated days 10.04.2026, 12.04.2026');
		// FCB 1 counts a pass from zero, and later versions count everything so
		expect(view('pass', days, 13)).toContain('Activated days 11.04.2026, 13.04.2026');
		expect(view('openTicket', days, 3)).toContain('Activated days 11.04.2026, 13.04.2026');
	});

	it('shows a tariff id written both ways, and a country listed twice', () => {
		const body = view('openTicket', {
			tariffs: [{ tariffIdNum: 5, tariffIdIA5: '5' }]
		});
		expect(body).toContain('tariff 5');
		expect(view('pass', { countries: [80, 80] })).toContain('Germany');
	});
});
