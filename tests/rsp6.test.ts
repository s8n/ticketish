// SPDX-FileCopyrightText: 2026 ave
// SPDX-License-Identifier: MIT OR EUPL-1.2

/**
 * UK RSP6. The ticket data lives inside an RSA signature with message
 * recovery, so the test signs a payload of its own with a throwaway key and
 * hands the parser the matching public key. No real ticket is involved.
 */
import { describe, expect, it } from 'vitest';
import { parseRsp6, isRsp6, type Rsp6TicketData } from '../src/lib/tickets/rsp/rsp6.ts';
import {
	buildRsp6,
	rsp6TicketBody,
	utnRef,
	type Rsp6Fields,
	type Rsp6Purchase
} from './helpers/rsp6.ts';

const FIELDS: Rsp6Fields = {
	ticketReference: 'TESTREF01',
	standardClass: true,
	lennonTicketType: 'SDS',
	fareLabel: 'ABC',
	originNlc: '1234',
	destinationNlc: '5678',
	sellingNlc: '9012',
	childTicket: false,
	couponType: 0,
	discountCode: 11,
	routeCode: 222,
	// 1997-01-01 plus 10000 days is 2024-05-19
	startDay: 10000,
	startMinutes: 9 * 60 + 45,
	specVersion: 1
};

const PURCHASE: Rsp6Purchase = {
	day: 9990,
	minutes: 600,
	pricePence: 1234,
	reference: 'PURCHREF',
	daysOfValidity: 0
};

describe('RSP6 tickets', () => {
	const built = buildRsp6(rsp6TicketBody(FIELDS));

	it('recognises the barcode shape', () => {
		expect(isRsp6(built.barcode)).toBe(true);
	});

	it('recovers the payload and reads the ticket fields', () => {
		const ticket = parseRsp6(built.barcode, built.keys);
		expect(ticket.error).toBeUndefined();
		expect(ticket.keyRecovered).toBe(true);
		expect(ticket.ticketType).toBe('06');
		expect(ticket.ticketRef).toBe(built.ticketRef);
		expect(ticket.issuerId).toBe(built.issuerId);

		const d = ticket.data as Rsp6TicketData;
		expect(d.kind).toBe('ticket');
		expect(d.ticketReference).toBe(FIELDS.ticketReference);
		expect(d.standardClass).toBe(true);
		expect(d.lennonTicketType).toBe(FIELDS.lennonTicketType);
		expect(d.fareLabel).toBe(FIELDS.fareLabel);
		expect(d.originNlc).toBe(FIELDS.originNlc);
		expect(d.destinationNlc).toBe(FIELDS.destinationNlc);
		expect(d.sellingNlc).toBe(FIELDS.sellingNlc);
		expect(d.couponType).toBe('single');
		expect(d.discountCode).toBe(FIELDS.discountCode);
		expect(d.routeCode).toBe(FIELDS.routeCode);
		expect(d.startDate).toBe('2024-05-19T09:45');
		expect(d.specVersion).toBe(FIELDS.specVersion);
		expect(d.purchase).toBeNull();
	});

	it('pads the retail service id number to four digits', () => {
		const body = rsp6TicketBody({
			...FIELDS,
			purchase: PURCHASE,
			reservations: [
				{ letters: 'XX', number: 200, coach: 'A', seatLetter: '', seatNumber: 12 },
				{ letters: 'YY', number: 12345, coach: 'B' }
			]
		});
		const { barcode, keys } = buildRsp6(body);
		const d = parseRsp6(barcode, keys).data as Rsp6TicketData;
		expect(d.reservations).toEqual([
			{ serviceId: 'XX0200', coach: 'A', seat: '12' },
			{ serviceId: 'YY12345', coach: 'B', seat: '' }
		]);
	});

	describe('free text', () => {
		const read = (fields: Partial<Rsp6Fields>) => {
			const { barcode, keys } = buildRsp6(rsp6TicketBody({ ...FIELDS, ...fields }));
			return (parseRsp6(barcode, keys).data as Rsp6TicketData).freeUse;
		};

		it('is read only when bit 385 says there is some', () => {
			expect(read({ freeText: 'HELLO', printFreeUse: false })).toBe('');
			expect(read({ freeText: 'HELLO', printFreeUse: true })).toBe('HELLO');
		});

		it('starts where the purchase details and reservations end', () => {
			const reservations = [{ letters: 'XX', number: 1, coach: 'A' }];
			const text = read({ purchase: PURCHASE, reservations, freeText: 'END', printFreeUse: true });
			expect(text).toBe('END');
		});

		it('stops at bit 783, or at 863 when bit 383 is set', () => {
			// from bit 390 that is 65 characters, or 78 extended
			const long = 'X'.repeat(80);
			const plain = read({ freeText: long, printFreeUse: true, bit383: false });
			const extended = read({ freeText: long, printFreeUse: true, bit383: true });
			expect(plain).toHaveLength(65);
			expect(extended).toHaveLength(78);
		});
	});

	describe('UTN', () => {
		// 1997-01-01 plus 9990 days is 2024-05-09, day 1225 of the cycle
		// that starts on 2020-12-31
		const ref = utnRef(1225, 4321, 98765);
		const read = (fields: Partial<Rsp6Fields>, issuerId = 'ZZ') => {
			const built = buildRsp6(rsp6TicketBody({ ...FIELDS, ...fields }), {
				ticketRef: ref,
				issuerId
			});
			return parseRsp6(built.barcode, built.keys);
		};

		it('reads the machine and transaction out of the reference', () => {
			const { utn } = read({ purchase: PURCHASE });
			expect(utn?.machine).toBe(4321);
			expect(utn?.transaction).toBe(98765);
			expect(utn?.dayOfIssue).toBe(1225);
		});

		it('pins the cycle to the purchase date', () => {
			expect(read({ purchase: PURCHASE }).utn?.issueDate).toBe('2024-05-09');
			// the same count on a ticket bought two cycles on
			const later = { ...PURCHASE, day: 13642 };
			expect(read({ purchase: later }).utn?.issueDate).toBe('2034-05-09');
		});

		it('falls back to the start date without purchase details', () => {
			// start 2024-05-19, ten days after the day of issue
			expect(read({}).utn?.issueDate).toBe('2024-05-09');
		});

		it('leaves the date out when no cycle comes near the ticket', () => {
			// day 1225 of any cycle is in May, two years from this start
			expect(read({ startDay: 10000 + 730 }).utn?.issueDate).toBeNull();
		});

		it('leaves the date out when the payload is unreadable', () => {
			const built = buildRsp6(rsp6TicketBody(FIELDS), { ticketRef: ref });
			const ticket = parseRsp6(built.barcode, {});
			expect(ticket.utn?.machine).toBe(4321);
			expect(ticket.utn?.issueDate).toBeNull();
		});

		it('counts plain 2048 day cycles for the issuers zuegli names', () => {
			// day 10 of the second 2048 day cycle, which starts 2021-08-09
			const day = { ...PURCHASE, day: 8996 };
			const built = buildRsp6(rsp6TicketBody({ ...FIELDS, purchase: day }), {
				ticketRef: utnRef(10, 1, 1),
				issuerId: 'TP'
			});
			expect(parseRsp6(built.barcode, built.keys).utn?.issueDate).toBe('2021-08-19');
		});

		it('is null for a reference outside the UTN alphabet', () => {
			// the vowels are not in it
			const built = buildRsp6(rsp6TicketBody(FIELDS), { ticketRef: 'AAAAAAAAA' });
			expect(parseRsp6(built.barcode, built.keys).utn).toBeNull();
		});
	});

	it('reports an unknown issuer instead of throwing', () => {
		const ticket = parseRsp6(built.barcode, {});
		expect(ticket.keyRecovered).toBe(false);
		expect(ticket.error).toMatch(/no published key/);
		expect(ticket.ticketRef).toBe(built.ticketRef);
	});

	it('reports failure when no key matches the signature', () => {
		const other = buildRsp6(rsp6TicketBody(FIELDS), { issuerId: 'ZZ' });
		// right issuer id, wrong key material
		const ticket = parseRsp6(built.barcode, other.keys);
		expect(ticket.keyRecovered).toBe(false);
		expect(ticket.error).toMatch(/recovery failed/);
	});
});
