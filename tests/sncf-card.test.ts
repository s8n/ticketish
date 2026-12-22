// SPDX-FileCopyrightText: 2026 ave
// SPDX-License-Identifier: MIT OR EUPL-1.2

/**
 * SNCF reduction cards, every payload laid out field by field from invented
 * values.
 */
import { describe, expect, it } from 'vitest';
import SncfCardView from '../src/lib/components/SncfCardView.svelte';
import { parsePayload } from '../src/lib/tickets/parse.ts';
import { isSncfCard, parseSncfCard } from '../src/lib/tickets/sncf/card.ts';
import { isSncfETicket } from '../src/lib/tickets/sncf/eticket.ts';
import { ascii } from './helpers/build.ts';
import { expectCoveredOnce } from './helpers/coverage.ts';
import { renderedText } from './helpers/render.ts';

const CARD = {
	magic: 'h0FV',
	pnr: '000000',
	document: '000000000',
	header: '1111',
	start: '05/03/2030',
	end: '31/12/2999',
	number: '29000000000000001',
	surname: 'X'.repeat(19),
	forename: 'X'.repeat(19),
	travelClass: '2',
	tariff: 'CW00',
	born: '01/01/2020'
};

function card(parts: Partial<typeof CARD> = {}): Uint8Array {
	const p = { ...CARD, ...parts };
	const text =
		p.magic + // 0
		p.pnr + // 4
		p.document + // 10
		p.header + // 19
		'0'.repeat(10) + // 23
		p.start + // 33
		p.end + // 43
		p.number.padEnd(19) + // 53
		p.surname.padEnd(19) + // 72
		p.forename.padEnd(19) + // 91
		p.travelClass + // 110
		p.tariff + // 111
		p.born; // 115
	expect(text.length).toBe(125);
	return ascii(text);
}

describe('SNCF cards', () => {
	it('is reached through the dispatcher', () => {
		expect(parsePayload(card()).kind).toBe('sncf-card');
	});

	it('reads the card and takes the placeholders for nothing', () => {
		expect(parseSncfCard(card())).toMatchObject({
			cardNumber: '29000000000000001',
			startDate: '2030-03-05',
			validUntil: null,
			surname: null,
			forename: null,
			dateOfBirth: null,
			travelClass: '2',
			tariffCode: 'CW00',
			productName: 'Carte Avantage Adulte',
			pnr: null,
			documentNumber: null,
			specimen: false,
			barcodeVersion: '1'
		});
	});

	it('reads the holder and the dates where they are filled in', () => {
		const t = parseSncfCard(
			card({ surname: 'TESTSURNAME', forename: 'HÉLÈNE', born: '01/02/1970', end: '04/03/2031' })
		);
		expect(t).toMatchObject({
			surname: 'TESTSURNAME',
			forename: 'HÉLÈNE',
			dateOfBirth: '1970-02-01',
			validUntil: '2031-03-04'
		});
	});

	it('is titled by the card, and says that the end of validity is missing', () => {
		const text = (tariff: string, end?: string) =>
			renderedText(SncfCardView, { card: parseSncfCard(card({ tariff, ...(end && { end }) })) });
		expect(text('LB00')).toContain('Carte Liberté');
		expect(text('LB00')).toContain('does not say when the card expires');
		expect(text('LB00')).not.toContain('XXX');
		expect(text('ZZ99', '04/03/2031')).toContain('SNCF card');
		expect(text('ZZ99', '04/03/2031')).not.toContain('does not say');
	});

	it('knows a specimen by the flag it shares with the e-billet', () => {
		expect(parseSncfCard(card({ header: '0111' })).specimen).toBe(true);
	});

	it('reads or lists every character once', () => {
		// the ticket sequence, 21 to 23, says nothing about a card
		const t = parseSncfCard(card());
		expectCoveredOnce(125, [[0, 23], [33, 125]], t.unidentified);
	});

	it('is kept apart from the e-billet', () => {
		expect(isSncfETicket(card())).toBe(false);
		expect(isSncfCard(card({ magic: 'h0CV' }))).toBe(false);
		expect(isSncfCard(card().subarray(0, 124))).toBe(false);
	});
});
