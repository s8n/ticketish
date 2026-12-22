// SPDX-FileCopyrightText: 2026 ave
// SPDX-License-Identifier: MIT OR EUPL-1.2

/**
 * SNCF TER tickets, every payload laid out field by field from invented
 * values. The station ids are picked off the bundled table.
 */
import { describe, expect, it } from 'vitest';
import SncfTerView from '../src/lib/components/SncfTerView.svelte';
import { containerInfo } from '../src/lib/components/containers.ts';
import { parsePayload } from '../src/lib/tickets/parse.ts';
import { isSncfTer, parseSncfTer } from '../src/lib/tickets/sncf/ter.ts';
import { ascii } from './helpers/build.ts';
import { expectCoveredOnce } from './helpers/coverage.ts';
import { renderedText } from './helpers/render.ts';

const TER = {
	head: '00T1',
	issuer: '0087',
	number: '000111222',
	from: 'FRCMR',
	to: 'FRBYM',
	via: '',
	zone: '',
	type: 'S',
	travel: '05032030',
	travelClass: '2',
	tariff: 'XX99',
	product: 'XX XX99 TEST PRODUCT',
	surname: 'TESTSURNAME',
	forename: 'HÉLÈNE',
	born: '01021970',
	type1: 'ADULTE',
	count1: '01',
	type2: '',
	count2: '00',
	validFrom: '05032030',
	validUntil: '05032030',
	zeros: '000000000000',
	issued: '040320301705',
	price: '0000001234',
	text: ''
};

function ter(parts: Partial<typeof TER> = {}): Uint8Array {
	const p = { ...TER, ...parts };
	const text =
		p.head + // 260
		p.issuer + // 264
		p.number + // 268
		p.from.padEnd(5) + // 277
		p.to.padEnd(5) + // 282
		p.via.padEnd(5) + // 287
		p.zone.padEnd(50) + // 292
		p.type + // 342
		p.travel + // 343
		p.travelClass + // 351
		p.tariff + // 352
		p.product.padEnd(20) + // 356
		p.surname.padEnd(19) + // 376
		p.forename.padEnd(19) + // 395
		p.born + // 414
		p.type1.padEnd(10) + // 422
		p.count1 + // 432
		p.type2.padEnd(10) + // 434
		p.count2 + // 444
		p.validFrom + // 446
		p.validUntil + // 454
		p.zeros + // 462
		p.issued + // 474
		p.price + // 486
		p.text.padEnd(190); // 496
	expect(text.length).toBe(426);
	const signature = Uint8Array.from({ length: 256 }, (_, i) => (i * 37 + 11) & 0xff);
	return new Uint8Array([...ascii('2200'), ...signature, ...ascii(text)]);
}

describe('SNCF TER tickets', () => {
	it('is reached through the dispatcher, ahead of SSB', () => {
		expect(parsePayload(ter()).kind).toBe('sncf-ter');
	});

	it('reads a ticket', () => {
		const t = parseSncfTer(ter({ via: 'FRAEG', text: 'A NOTE' }));
		expect(t).toMatchObject({
			issuerRics: 87,
			ticketNumber: '000111222',
			originCode: 'FRCMR',
			destinationCode: 'FRBYM',
			viaCode: 'FRAEG',
			zone: null,
			ticketType: 'S',
			travelDate: '2030-03-05',
			travelClass: '2',
			tariffCode: 'XX99',
			productName: 'XX XX99 TEST PRODUCT',
			surname: 'TESTSURNAME',
			forename: 'HÉLÈNE',
			dateOfBirth: '1970-02-01',
			travellers: [{ type: 'ADULTE', count: 1 }],
			validFrom: '2030-03-05',
			validUntil: '2030-03-05',
			issuedAt: '2030-03-04T17:05',
			priceCents: 1234,
			freeText: 'A NOTE'
		});
	});

	it('reads a zone pass, which names no stations', () => {
		const pass = ter({
			head: '00T5', from: '', to: '', zone: 'ZONE DE TEST', type: 'A', validUntil: '06032030'
		});
		const t = parseSncfTer(pass);
		expect(t.originCode).toBeNull();
		expect(t.destinationCode).toBeNull();
		expect(t.zone).toBe('ZONE DE TEST');
		const text = renderedText(SncfTerView, { ticket: t });
		expect(text).toContain('TER pass');
		expect(text).toContain('ZONE DE TEST');
		expect(text).toContain('Valid until 06.03.2030');
	});

	it('shows a one day ticket without repeating the day as its validity', () => {
		const text = renderedText(SncfTerView, {
			ticket: parseSncfTer(ter({ count1: '02', type2: 'ENFANT', count2: '01' }))
		});
		expect(text).toContain('Travel date 05.03.2030');
		expect(text).not.toContain('Valid from');
		expect(text).toContain('2 adults, 1 child');
		expect(text).toContain('12,34 EUR');
		expect(text).toContain('04.03.2030 17:05');
	});

	it('leaves out dates and amounts that are not there', () => {
		const t = parseSncfTer(
			ter({ born: '31021970', issued: '040320302561', price: ' '.repeat(10), count1: '00' })
		);
		expect(t.dateOfBirth).toBeNull();
		expect(t.issuedAt).toBeNull();
		expect(t.priceCents).toBeNull();
		expect(t.travellers).toEqual([]);
	});

	it('names SNCF as the issuer under the code the register gives to its network', () => {
		const c = parsePayload(ter());
		const ctx = { vdvOrgs: null, issuerNames: null, novaOrgs: null, airlines: null };
		expect(containerInfo(c).issuer?.(c, ctx)).toBe('SNCF');
		const other = parsePayload(ter({ issuer: '9999' }));
		expect(containerInfo(other).issuer?.(other, ctx)).toBe('RICS 9999');
	});

	it('reads or lists every character once', () => {
		const t = parseSncfTer(ter());
		expectCoveredOnce(686, [[0, 260], [264, 462], [474, 686]], t.unidentified);
	});

	it('takes only the full record with its constants', () => {
		expect(isSncfTer(ter())).toBe(true);
		expect(isSncfTer(ter().subarray(0, 685))).toBe(false);
		expect(isSncfTer(ter({ head: '00X1' }))).toBe(false);
		const binary = ter();
		binary[300] = 0;
		expect(isSncfTer(binary)).toBe(false);
	});
});
