// SPDX-FileCopyrightText: 2026 ave
// SPDX-License-Identifier: MIT OR EUPL-1.2

/** UIC 918.3 "#UT" static barcode envelope (also carries U_FLEX for 918.9-era DB tickets). */
import { unzlibSync } from 'fflate';
import type { RawRecord, Uic9183Envelope } from '../types.ts';
import { parseRecord } from '../registry.ts';
import { ascii, startsWith, utf8OrNull } from '../bytes.ts';

export function isUic9183(data: Uint8Array): boolean {
	return startsWith(data, '#UT');
}

/** A record header: six character id, two digit version, four digit length. */
const RECORD_HEADER = /^[ -~]{6}\d{2}\d{4}$/;

/** Whether a record can end at `off`: at the end, or where another one starts. */
const isBoundary = (raw: Uint8Array, off: number) =>
	off === raw.length ||
	(off + 12 <= raw.length && RECORD_HEADER.test(ascii(raw.subarray(off, off + 12))));

/** Where `count` UTF-8 characters from `start` end, or null when they do not fit. */
function characterEnd(raw: Uint8Array, start: number, count: number): number | null {
	let off = start;
	for (let i = 0; i < count; i++) {
		if (off >= raw.length) return null;
		off++;
		while (off < raw.length && (raw[off] & 0xc0) === 0x80) off++;
	}
	return utf8OrNull(raw.subarray(start, off)) === null ? null : off;
}

/**
 * Split the decompressed payload into records. Record headers declare a total
 * length (including the 12 header bytes); some issuers count UTF-8 characters
 * instead of bytes. Bytes are tried first, and characters where the bytes do
 * not end on a record boundary and the characters do.
 *
 * What cannot be framed after a good record comes back as `rest`, since the
 * records before it are still the ticket. With no good record it throws.
 */
function splitRecords(raw: Uint8Array): {
	records: RawRecord[];
	rest?: { data: Uint8Array; error: string };
} {
	const records: RawRecord[] = [];
	let off = 0;
	const stop = (error: string) => {
		if (!records.length) throw new Error(error);
		return { records, rest: { data: raw.subarray(off), error } };
	};
	while (off < raw.length) {
		const chunk = raw.subarray(off);
		if (chunk.length < 12) return stop('trailing garbage in UIC record stream');
		const id = ascii(chunk.subarray(0, 6));
		const version = parseInt(ascii(chunk.subarray(6, 8)), 10);
		const lengthField = ascii(chunk.subarray(8, 12));
		const length = parseInt(lengthField, 10);
		// The length counts the 12 header bytes, so anything shorter would
		// leave the offset where it is and read the same record forever.
		if (!/^[ -~]{6}$/.test(id) || Number.isNaN(version) || !/^\d{4}$/.test(lengthField) || length < 12) {
			return stop(`malformed record header at offset ${off}`);
		}
		let end = off + length;
		let utf8Length = false;
		if (!isBoundary(raw, end)) {
			const counted = characterEnd(raw, off + 12, length - 12);
			if (counted !== null && counted !== end && isBoundary(raw, counted)) {
				end = counted;
				utf8Length = true;
			} else if (end > raw.length) {
				return stop('UIC record data too short');
			}
		}
		records.push({ id, version, data: raw.subarray(off + 12, end), utf8Length });
		off = end;
	}
	return { records };
}

export function parseUic9183(data: Uint8Array): Uic9183Envelope {
	if (!isUic9183(data)) throw new Error('not a #UT barcode');
	const envelopeVersion = parseInt(ascii(data.subarray(3, 5)), 10);
	if (envelopeVersion !== 1 && envelopeVersion !== 2) {
		throw new Error(`unsupported UIC envelope version ${envelopeVersion}`);
	}
	const issuerRics = parseInt(ascii(data.subarray(5, 9)), 10);
	const keyId = ascii(data.subarray(9, 14));
	const sigLen = envelopeVersion === 1 ? 50 : 64;
	const signature = data.subarray(14, 14 + sigLen);
	const rest = data.subarray(14 + sigLen);
	const dataLength = parseInt(ascii(rest.subarray(0, 4)), 10);
	if (Number.isNaN(dataLength) || rest.length < 4 + dataLength) {
		throw new Error('UIC ticket data truncated');
	}
	const signedData = rest.subarray(4, 4 + dataLength);
	const raw = unzlibSync(signedData);
	const { records: framed, rest: unread } = splitRecords(raw);
	const records = framed.map((r) => parseRecord(r, { issuerRics }));
	if (unread) {
		records.push({
			id: 'unread',
			version: 0,
			raw: unread.data,
			kind: 'unknown',
			data: null,
			error: unread.error
		});
	}
	return { envelopeVersion, issuerRics, keyId, signature, signedData, records };
}
