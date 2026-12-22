// SPDX-FileCopyrightText: 2026 ave
// SPDX-License-Identifier: MIT OR EUPL-1.2

/**
 * UK RSP6. The ticket data lives inside an RSA signature with message
 * recovery, so the test signs a payload of its own with a throwaway key and
 * hands the parser the matching public key. No real ticket is involved.
 */
import { describe, expect, it } from 'vitest';
import {
	parseRsp6,
	isRsp6,
	rsp6LastDay,
	type Rsp6RailcardData,
	type Rsp6TicketData
} from '../src/lib/tickets/rsp/rsp6.ts';
import {
	buildRsp6,
	rsp6RailcardBody,
	rsp6TicketBody,
	toBase26,
	utnRef,
	type Rsp6Fields,
	type Rsp6RailcardFields,
	type Rsp6Purchase
} from './helpers/rsp6.ts';
import { testKey } from './helpers/build.ts';
import { expectCoveredOnce } from './helpers/coverage.ts';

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
	daysAfterStart: 0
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

	it('recovers a signature that ends in a zero byte', () => {
		// base26 is written from the signature's bytes back to front, so its
		// last byte leads the number and a zero there is not in the digits
		const key = testKey();
		for (let i = 0; i < 5000; i++) {
			const fields = { ...FIELDS, startDay: 10000 + i };
			const { barcode, keys, signature } = buildRsp6(rsp6TicketBody(fields), { key });
			if (signature[signature.length - 1] !== 0) continue;
			const t = parseRsp6(barcode, keys);
			expect(t.error).toBeUndefined();
			expect((t.data as Rsp6TicketData).fareLabel).toBe(FIELDS.fareLabel);
			return;
		}
		throw new Error('no signature ended in a zero byte');
	});

	it('reads a ticket with data blocks after its signature', () => {
		const { barcode, keys, signature } = buildRsp6(rsp6TicketBody(FIELDS));
		const blocks = [0x00, 0x01, 0x03, 0x01, 0x01, 0x2a];
		const text = new TextDecoder().decode(barcode).slice(0, 15);
		const longer = toBase26(new Uint8Array([...signature, ...blocks]));
		const t = parseRsp6(new TextEncoder().encode(text + longer), keys);
		expect((t.data as Rsp6TicketData).fareLabel).toBe(FIELDS.fareLabel);
		expect(t.additionalHex).toBe('00010301012a');
		expect(parseRsp6(barcode, keys).additionalHex).toBeUndefined();
	});

	it('reads four reservations beside the purchase details', () => {
		const reservations = [1, 2, 3, 4].map((number) => ({ letters: 'XX', number, coach: 'A' }));
		const { barcode, keys } = buildRsp6(
			rsp6TicketBody({ ...FIELDS, purchase: PURCHASE, reservations })
		);
		const d = parseRsp6(barcode, keys).data as Rsp6TicketData;
		expect(d.reservations.map((r) => r.serviceId)).toEqual(['XX0001', 'XX0002', 'XX0003', 'XX0004']);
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

	describe('header fields', () => {
		const read = (fields: Partial<Rsp6Fields>) => {
			const { barcode, keys } = buildRsp6(rsp6TicketBody({ ...FIELDS, ...fields }));
			return parseRsp6(barcode, keys).data as Rsp6TicketData;
		};

		it('reads the fields both references agree on', () => {
			const d = read({
				checksum: 'Q',
				barcodeVersion: 5,
				parentReference: 'PARENTREF',
				gender: 2,
				limitedDuration: 5,
				printFreeUse: true,
				freeText: 'NOTE'
			});
			expect(d.checksum).toBe('Q');
			expect(d.barcodeVersion).toBe(5);
			expect(d.parentTicketReference).toBe('PARENTREF');
			expect(d.passengerGender).toBe(2);
			expect(d.limitedDurationCode).toBe(5);
			expect(d.limitedDurationMinutes).toBe(90);
			expect(d.printFreeUse).toBe(true);
		});

		it('writes the passenger id as rsp6-decoder does', () => {
			expect(read({ passengerId: 30042 }).passengerIdCode).toBe('PPT0042');
			expect(read({ passengerId: 79999 }).passengerIdCode).toBe('NHS9999');
			// no prefix for an id under ten thousand, nor past the list
			expect(read({ passengerId: 42 }).passengerIdCode).toBeNull();
			expect(read({ passengerId: 80001 }).passengerIdCode).toBeNull();
			expect(read({ passengerId: 80001 }).passengerId).toBe(80001);
		});

		it('leaves a limited duration outside the table as the code', () => {
			const d = read({ limitedDuration: 15 });
			expect(d.limitedDurationCode).toBe(15);
			expect(d.limitedDurationMinutes).toBeNull();
		});

		it('reads the fare details where RSPS3001 has them', () => {
			const d = read({
				supplementCode: 'SUP',
				viaLondon: true,
				interchangeNlc: '0123',
				purchase: {
					...PURCHASE,
					discounted: true,
					validityCode: 'R1',
					daysAfterStart: 6,
					additionalAdults: 2,
					additionalChildren: 1
				}
			});
			expect(d.supplementCode).toBe('SUP');
			expect(d.viaLondon).toBe(true);
			expect(d.interchangeNlc).toBe('123');
			expect(d.purchase).toMatchObject({
				discounted: true,
				validityCode: 'R1',
				additionalAdults: 2,
				additionalChildren: 1
			});
			// starts on 2024-05-19 and is accepted for six days after it
			expect(rsp6LastDay(d)).toBe('2024-05-25');
			expect(rsp6LastDay(read({}))).toBeNull();
		});

		it('lists every bit no field reads, exactly once', () => {
			// the ranges the parser reads, by field
			const header: [number, number][] = [
				[0, 1], [5, 6], [6, 8], [8, 62], [62, 68], [68, 72], [72, 73], [73, 91],
				[91, 109], [109, 133], [133, 157], [157, 181], [181, 182], [182, 184],
				[184, 194], [194, 211], [211, 225], [225, 236], [236, 238], [238, 255],
				[255, 327], [327, 329], [329, 347], [347, 348], [348, 372], [372, 373], [373, 379], [379, 383],
				[384, 385], [385, 386], [386, 390]
			];
			const purchase: [number, number][] = [[390, 436], [436, 449], [449, 497], [497, 512]];
			const reservations = [
				{ letters: 'XX', number: 1, coach: 'A' },
				{ letters: 'YY', number: 2, coach: 'B' }
			];
			const cases: [Partial<Rsp6Fields>, [number, number][]][] = [
				[{}, header],
				[{ purchase: PURCHASE }, [...header, ...purchase]],
				[{ reservations }, [...header, [390, 480]]],
				[
					{ purchase: PURCHASE, reservations, printFreeUse: true, freeText: 'TEXT' },
					// the free text runs in whole characters to 863, from 602
					[...header, ...purchase, [512, 602], [602, 602 + 43 * 6]]
				],
				[{ printFreeUse: true, bit383: false }, [...header, [390, 390 + 65 * 6]]]
			];
			for (const [fields, fieldRanges] of cases) {
				const d = read(fields);
				expectCoveredOnce(108 * 8, fieldRanges, d.unidentified);
			}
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

	describe('railcards', () => {
		const read = (fields: Rsp6RailcardFields) => {
			const built = buildRsp6(rsp6RailcardBody(fields), { ticketType: '08' });
			return parseRsp6(built.barcode, built.keys).data as Rsp6RailcardData;
		};

		it('reads the header and the selling machine', () => {
			const d = read({
				mandatoryManualCheck: true,
				nonRevenue: true,
				checksum: 'K',
				barcodeVersion: 3,
				sellingMachineType: 17,
				sellingMachineNumber: 1234,
				sellingTransactionNumber: 98765,
				noIpe: true,
				sellingNlc: '0123'
			});
			expect(d.kind).toBe('railcard');
			expect(d.mandatoryManualCheck).toBe(true);
			expect(d.nonRevenue).toBe(true);
			expect(d.issuerId).toBe('ZZ');
			expect(d.ticketReference).toBe('RCREF0001');
			expect(d.checksum).toBe('K');
			expect(d.barcodeVersion).toBe(3);
			expect(d.sellingMachineType).toBe(17);
			expect(d.sellingNlc).toBe('123');
			expect(d.sellingMachineNumber).toBe(1234);
			expect(d.sellingTransactionNumber).toBe(98765);
			expect(d.noIpe).toBe(true);
			expect(d.passenger1).toBe('MX TEST PERSON');
		});

		it('names the regional railcards', () => {
			expect(read({ railcardType: 'DCR' }).railcardTypeName).toBe('Devon & Cornwall Railcard');
			expect(read({ railcardType: 'HRC' }).railcardTypeName).toBe('Highlands Railcard');
			expect(read({ railcardType: 'ZZZ' }).railcardTypeName).toBe('ZZZ');
		});

		it('lists every bit no field reads, exactly once', () => {
			const fields: [number, number][] = [
				[0, 1], [1, 2], [2, 4], [4, 16], [16, 70], [70, 76], [76, 80], [80, 94],
				[94, 108], [108, 312], [312, 516], [516, 541], [566, 584], [584, 680],
				[680, 687], [687, 711], [711, 725], [725, 742], [742, 743], [744, 864]
			];
			const d = read({});
			expectCoveredOnce(108 * 8, fields, d.unidentified);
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
