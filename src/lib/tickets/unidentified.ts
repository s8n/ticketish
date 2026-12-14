// SPDX-FileCopyrightText: 2026 ave
// SPDX-License-Identifier: MIT OR EUPL-1.2

/**
 * The parts of a payload no field reads, listed with what is known of them.
 *
 * Formats read without a specification leave ranges whose meaning has not
 * been worked out. Rather than drop them, a parser lists them here, each with
 * a hint saying what the tickets read so far had there, so the view can show
 * them under a collapsed "Unidentified fields" and a reader holding a ticket
 * that disagrees can see it. A parser that lists ranges should also have a
 * test that its fields and these ranges cover the payload exactly once, so a
 * bit cannot fall out of both.
 *
 * A range is counted in whatever unit the format is addressed in: bits for
 * the bit-packed ones, bytes for the byte-aligned ones, characters for fixed
 * width text and fields for the delimited ones.
 */
import type { Bits } from './bits.ts';

export type Unit = 'bit' | 'byte' | 'char' | 'field';

export interface UnidentifiedField {
	unit: Unit;
	start: number;
	/** Exclusive. */
	end: number;
	/**
	 * The content as found: bits as 0s and 1s most significant first, bytes
	 * as hex, characters and fields as the text itself.
	 */
	raw: string;
	/** The bits or bytes as one unsigned big-endian number, where they fit in 32 bits. */
	value: number | null;
	/** What is known of the range from the tickets read so far. */
	hint: string;
}

/** A range and its hint, the way the parsers write their lists down. */
export type Range = readonly [start: number, end: number, hint: string];

const byStart = (ranges: readonly Range[]) => [...ranges].sort((x, y) => x[0] - y[0]);

/** Bit ranges of a bit-packed payload. */
export function unidentifiedBits(d: Bits, ranges: readonly Range[]): UnidentifiedField[] {
	return byStart(ranges).map(([start, end, hint]) => {
		let raw = '';
		for (let i = start; i < end; i++) raw += d.bit(i);
		return { unit: 'bit', start, end, raw, value: end - start <= 32 ? d.int(start, end) : null, hint };
	});
}

/** Byte ranges of a byte-aligned payload. */
export function unidentifiedBytes(data: Uint8Array, ranges: readonly Range[]): UnidentifiedField[] {
	return byStart(ranges).map(([start, end, hint]) => {
		const bytes = data.subarray(start, end);
		const raw = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join(' ');
		let value: number | null = null;
		if (end - start <= 4) {
			value = 0;
			for (const b of bytes) value = value * 256 + b;
		}
		return { unit: 'byte', start, end, raw, value, hint };
	});
}

/** Character ranges of a fixed width text payload. */
export function unidentifiedChars(text: string, ranges: readonly Range[]): UnidentifiedField[] {
	return byStart(ranges).map(([start, end, hint]) => ({
		unit: 'char',
		start,
		end,
		raw: text.slice(start, end),
		value: null,
		hint
	}));
}

/** Fields of a delimited payload, one entry each, by index. */
export function unidentifiedFields(
	fields: readonly string[],
	hints: readonly (readonly [index: number, hint: string])[]
): UnidentifiedField[] {
	return [...hints]
		.sort((x, y) => x[0] - y[0])
		.filter(([i]) => i < fields.length)
		.map(([i, hint]) => ({ unit: 'field', start: i, end: i + 1, raw: fields[i], value: null, hint }));
}

const UNIT_NAMES: Record<Unit, [one: string, many: string]> = {
	bit: ['Bit', 'Bits'],
	byte: ['Byte', 'Bytes'],
	char: ['Character', 'Characters'],
	field: ['Field', 'Fields']
};

/** "Bit 109", "Bits 18–21": where the range sits, last position inclusive. */
export function rangeLabel(f: Pick<UnidentifiedField, 'unit' | 'start' | 'end'>): string {
	const [one, many] = UNIT_NAMES[f.unit];
	return f.end - f.start === 1 ? `${one} ${f.start}` : `${many} ${f.start}–${f.end - 1}`;
}
