// SPDX-FileCopyrightText: 2026 ave
// SPDX-License-Identifier: MIT OR EUPL-1.2

/**
 * Synthetic Renfe barcodes.
 *
 * The layout is fixed width printable ASCII, so a payload is built by writing
 * the fields at their offsets and padding the rest. Every value here is made
 * up: the station codes are ones the app's own table knows, the localizador is
 * not a booking, and the signature is a run of base64 characters rather than a
 * signature over anything.
 */

import { ascii } from './build.ts';

export { ascii };

export interface RenfeParts {
	ticketNumber?: string;
	/** Five digits, as printed: "01071" is Renfe Viajeros' RICS code. */
	company?: string;
	train?: string;
	/** dd/mm/yyyy, which is how the long form writes it. */
	date?: string;
	time?: string;
	/** Seven digits each, which is how the long form pads a station code. */
	origin?: string;
	destination?: string;
	coach?: string;
	seat?: string;
	/** Two characters, "00" on every ticket seen. */
	combined?: string;
	/** Seven digits, all zero where there is no intermediate station. */
	via?: string;
	booking?: string;
	/** The Combinado Cercanías code; empty leaves the ".." and the code off. */
	code?: string;
}

const DEFAULTS: Required<RenfeParts> = {
	ticketNumber: '7250000000001',
	company: '01071',
	train: '04321',
	date: '19/05/2024',
	time: '11:00',
	origin: '0004040',
	destination: '0051003',
	coach: '005',
	seat: '12A',
	combined: '00',
	via: '0000000',
	booking: 'TESTAB',
	code: 'QX7TZ'
};

/** The short block, which Renfe also issues on its own as a QR code. */
export function renfeBlockB(parts: RenfeParts = {}): string {
	const p = { ...DEFAULTS, ...parts };
	const compact = p.date.slice(0, 2) + p.date.slice(3, 5) + p.date.slice(8, 10);
	// the short block writes a station in five digits, the long form in seven
	const from = p.origin.slice(-5);
	const to = p.destination.slice(-5);
	// the three characters after the seat are not understood, so they are
	// filled with something plausible rather than claimed to be empty
	const head = `${p.ticketNumber}${from}${to}${compact}${p.train}${p.coach}${p.seat}010${p.booking}`;
	return p.code ? `${head}..${p.code}` : head;
}

/**
 * The long Aztec form, laid out as ADIF's Network Statement gives it: the
 * common head, ADIF's reserved zeros, the operator's block (Renfe's short
 * block, "0" filled), then the signature padded with "~" to 516.
 */
export function renfeAztec(parts: RenfeParts = {}): Uint8Array {
	const p = { ...DEFAULTS, ...parts };
	const blockA =
		p.ticketNumber + p.company + p.train + p.date + p.time +
		p.origin + p.destination + p.coach + p.seat + p.combined + p.via;
	const signature = 'bm90IGEgc2lnbmF0dXJlIG92ZXIgYW55dGhpbmcsIG1hZGUgdXAgZm9yIHRlc3Rz';
	const body = blockA.padEnd(100, '0') + renfeBlockB(parts);
	return ascii(body.padEnd(416, '0') + signature + '~'.repeat(36));
}
