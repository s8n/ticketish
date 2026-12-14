// SPDX-FileCopyrightText: 2026 ave
// SPDX-License-Identifier: MIT OR EUPL-1.2

/**
 * Builds a synthetic UK RSP6 barcode. The ticket data lives inside an RSA
 * signature with message recovery, so a throwaway key signs it and the test
 * hands the matching public key to the parser.
 */
import { BitWriter, modPow, sha256, testKey, toBigInt, toBytes, type TestKey } from './build.ts';
import type { RspKeyStore } from '../../src/lib/tickets/rsp/rsp6.ts';

/** As few bytes as hold the number, which is how the signature is written. */
const minimalBytes = (n: bigint) => toBytes(n, Math.ceil(n.toString(16).length / 2));

/** PKCS#1 v1.5 style block: 00 01 FF.. 00 || body || SHA-256(body)[0..8]. */
function sign(body: Uint8Array, key: TestKey): bigint {
	const check = sha256(body).subarray(0, 8);
	const data = new Uint8Array(body.length + check.length);
	data.set(body);
	data.set(check, body.length);

	const block = new Uint8Array(key.length);
	block[0] = 0x00;
	block[1] = 0x01;
	const padLength = key.length - data.length - 3;
	if (padLength < 8) throw new Error('payload too large for this key');
	block.fill(0xff, 2, 2 + padLength);
	block[2 + padLength] = 0x00;
	block.set(data, 3 + padLength);
	return modPow(toBigInt(block), key.d, key.n);
}

/** Inverse of the reader's base26: least significant digit first, bytes reversed. */
function toBase26(signature: bigint): string | null {
	const be = minimalBytes(signature);
	const reversed = new Uint8Array(be).reverse();
	// the reader drops leading zeros when it converts back, so refuse a
	// signature whose last byte is zero rather than emit something lossy
	if (reversed[0] === 0) return null;
	let num = toBigInt(reversed);
	let out = '';
	while (num > 0n) {
		out += String.fromCharCode(65 + Number(num % 26n));
		num /= 26n;
	}
	return out;
}

/**
 * A ticket reference that reads as the given UTN: the day of issue,
 * machine and transaction packed into a number and written in base 30.
 */
export function utnRef(dayOfIssue: number, machine: number, transaction: number): string {
	const alphabet = 'BCDEFGHJKLMNPQRSTVWXYZ23456789';
	let n = (BigInt(dayOfIssue) << 31n) | (BigInt(machine) << 17n) | BigInt(transaction);
	let out = '';
	for (let i = 0; i < 9; i++) {
		out = alphabet[Number(n % 30n)] + out;
		n /= 30n;
	}
	return out;
}

export interface BuiltRsp6 {
	barcode: Uint8Array;
	keys: RspKeyStore;
	issuerId: string;
	ticketRef: string;
}

/** Assemble a barcode around an already bit-packed ticket body. */
export function buildRsp6(
	body: Uint8Array,
	{ issuerId = 'ZZ', ticketRef = 'TESTREF01', ticketType = '06' } = {}
): BuiltRsp6 {
	for (let attempt = 0; attempt < 20; attempt++) {
		const key = testKey();
		const base26 = toBase26(sign(body, key));
		if (!base26) continue;
		const text = `${ticketType}${ticketRef}00${issuerId}${base26}`;
		return {
			barcode: new Uint8Array([...text].map((c) => c.charCodeAt(0))),
			issuerId,
			ticketRef,
			keys: {
				[issuerId]: [
					{ issuer_id: issuerId, modulus_hex: key.modulusHex, public_exponent_hex: key.exponentHex }
				]
			}
		};
	}
	throw new Error('could not build an RSP6 barcode');
}

/** The purchase details, present when bit 384 is set. */
export interface Rsp6Purchase {
	/** Days since 1997-01-01. */
	day: number;
	minutes: number;
	pricePence: number;
	/** Bits 436 to 449, whose reading is disputed, as one number. */
	bits436?: number;
	reference: string;
	daysOfValidity: number;
	/** Bits 506 to 512, whose reading is disputed, as one number. */
	bits506?: number;
}

export interface Rsp6ReservationFields {
	/** The two letters of the retail service id. */
	letters: string;
	/** Its number, written as a 14 bit integer. */
	number: number;
	coach: string;
	seatLetter?: string;
	seatNumber?: number;
}

export interface Rsp6Fields {
	ticketReference: string;
	standardClass: boolean;
	lennonTicketType: string;
	fareLabel: string;
	originNlc: string;
	destinationNlc: string;
	sellingNlc: string;
	childTicket: boolean;
	couponType: number;
	discountCode: number;
	routeCode: number;
	/** Days since 1997-01-01. */
	startDay: number;
	startMinutes: number;
	specVersion: number;
	/** 0 not set, 1 valid after, 2 specific departure, 3 suggested departure. */
	departTimeFlag?: number;
	mandatoryManualCheck?: boolean;
	/** Bits 1 to 4, whose reading is disputed, as one number. */
	bits1?: number;
	nonRevenue?: boolean;
	checksum?: string;
	barcodeVersion?: number;
	passengerId?: number;
	/** Bits 255 to 327, twelve characters. */
	parentReference?: string;
	gender?: number;
	restrictionCode?: string;
	/** Bits 347 to 371, whose reading is disputed, as one number. */
	bits347?: number;
	bidirectional?: boolean;
	carnetCount?: number;
	limitedDuration?: number;
	/** Bit 383, whose reading is disputed. Set unless said otherwise. */
	bit383?: boolean;
	/** Bit 385, which says free text follows the reservations. */
	printFreeUse?: boolean;
	purchase?: Rsp6Purchase;
	reservations?: Rsp6ReservationFields[];
	/** Written straight after the reservations, whatever bit 385 says. */
	freeText?: string;
	/** Bytes in the payload, 108 unless a test needs a longer one. */
	length?: number;
}

/** Pack the ticket record the parser reads. */
export function rsp6TicketBody(f: Rsp6Fields): Uint8Array {
	const w = new BitWriter();
	w.bool(f.mandatoryManualCheck ?? false);
	w.int(f.bits1 ?? 0, 4); // bits 1..5
	w.bool(f.nonRevenue ?? false);
	w.int(f.specVersion, 2);
	w.str6(f.ticketReference, 9); // bits 8..62
	w.str6(f.checksum ?? '', 1); // bits 62..68
	w.int(f.barcodeVersion ?? 0, 4);
	w.bool(f.standardClass);
	w.str6(f.lennonTicketType, 3);
	w.str6(f.fareLabel, 3);
	w.str6(f.originNlc.padStart(4, '0'), 4);
	w.str6(f.destinationNlc.padStart(4, '0'), 4);
	w.str6(f.sellingNlc.padStart(4, '0'), 4);
	w.bool(f.childTicket);
	w.int(f.couponType, 2);
	w.int(f.discountCode, 10);
	w.int(f.routeCode, 17);
	w.int(f.startDay, 14);
	w.int(f.startMinutes, 11);
	w.int(f.departTimeFlag ?? 0, 2);
	w.int(f.passengerId ?? 0, 17);
	w.str6(f.parentReference ?? '', 12); // bits 255..327
	w.int(f.gender ?? 0, 2);
	w.str6(f.restrictionCode ?? '', 3); // bits 329..347
	w.int(f.bits347 ?? 0, 25); // bits 347..372
	w.bool(f.bidirectional ?? false);
	w.int(f.carnetCount ?? 0, 6);
	w.int(f.limitedDuration ?? 0, 4);
	w.bool(f.bit383 ?? true);
	w.bool(f.purchase !== undefined); // bit 384
	w.bool(f.printFreeUse ?? false);
	w.int(f.reservations?.length ?? 0, 4);
	if (f.purchase) {
		const p = f.purchase;
		w.int(p.day, 14);
		w.int(p.minutes, 11);
		w.int(p.pricePence, 21);
		w.int(p.bits436 ?? 0, 13);
		w.str6(p.reference, 8);
		w.int(p.daysOfValidity, 9);
		w.int(p.bits506 ?? 0, 6);
	}
	for (const r of f.reservations ?? []) {
		w.str6(r.letters, 2);
		w.int(r.number, 14);
		w.str6(r.coach, 1);
		w.str6(r.seatLetter ?? '', 1);
		w.int(r.seatNumber ?? 0, 7);
	}
	if (f.freeText) w.str6(f.freeText, f.freeText.length);
	const length = f.length ?? 108;
	return w.padTo(length * 8).bytes(length);
}

export interface Rsp6RailcardFields {
	mandatoryManualCheck?: boolean;
	nonRevenue?: boolean;
	specVersion?: number;
	issuerId?: string;
	ticketReference?: string;
	checksum?: string;
	barcodeVersion?: number;
	/** Days since 1997-01-01. */
	startDay?: number;
	endDay?: number;
	holder?: [title: string, forename: string, surname: string];
	railcardType?: string;
	railcardNumber?: string;
	sellingMachineType?: number;
	sellingNlc?: string;
	sellingMachineNumber?: number;
	sellingTransactionNumber?: number;
	noIpe?: boolean;
	freeText?: string;
}

/** Pack the 108 byte railcard record, every name invented. */
export function rsp6RailcardBody(f: Rsp6RailcardFields = {}): Uint8Array {
	const w = new BitWriter();
	const [title, forename, surname] = f.holder ?? ['MX', 'TEST', 'PERSON'];
	w.bool(f.mandatoryManualCheck ?? false);
	w.bool(f.nonRevenue ?? false);
	w.int(f.specVersion ?? 1, 2);
	w.str6(f.issuerId ?? 'ZZ', 2); // bits 4..16
	w.str6(f.ticketReference ?? 'RCREF0001', 9); // bits 16..70
	w.str6(f.checksum ?? '', 1);
	w.int(f.barcodeVersion ?? 0, 4);
	w.int(f.startDay ?? 10000, 14);
	w.int(f.endDay ?? 10365, 14);
	w.str6(title, 4).str6(forename, 15).str6(surname, 15); // bits 108..312
	w.str6('', 4).str6('', 15).str6('', 15); // second holder, bits 312..516
	w.int(9990, 14).int(600, 11); // purchase, bits 516..541
	w.int(0, 25); // reserved
	w.str6(f.railcardType ?? 'YNG', 3); // bits 566..584
	w.str6(f.railcardNumber ?? 'RC0000000001', 16); // bits 584..680
	w.int(f.sellingMachineType ?? 0, 7);
	w.str6((f.sellingNlc ?? '9012').padStart(4, '0'), 4); // bits 687..711
	w.int(f.sellingMachineNumber ?? 0, 14);
	w.int(f.sellingTransactionNumber ?? 0, 17);
	w.bool(f.noIpe ?? false);
	w.bool(false); // reserved
	w.str6(f.freeText ?? '', 20); // bits 744..864
	return w.padTo(108 * 8).bytes(108);
}
