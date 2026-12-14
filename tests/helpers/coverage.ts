// SPDX-FileCopyrightText: 2026 ave
// SPDX-License-Identifier: MIT OR EUPL-1.2

/**
 * The check every format with an unidentified list makes: what its fields
 * read and what it lists as unidentified cover the payload between them, and
 * nothing in it twice. Units are whatever the format counts in, bits, bytes,
 * characters or fields.
 */
import { expect } from 'vitest';

/** A half-open range of units, or a single unit by its index. */
export type Read = readonly [start: number, end: number] | number;

/**
 * Fails naming the first unit of `length` that nothing reads, that two
 * things read, or that a range reaches past the end.
 */
export function expectCoveredOnce(
	length: number,
	read: readonly Read[],
	unidentified: readonly { start: number; end: number }[]
): void {
	const seen = new Array<number>(length).fill(0);
	let beyond: number | null = null;
	const ranges = [
		...read.map((r) => (typeof r === 'number' ? ([r, r + 1] as const) : r)),
		...unidentified.map((f) => [f.start, f.end] as const)
	];
	for (const [start, end] of ranges) {
		for (let i = start; i < end; i++) {
			if (i < 0 || i >= length) beyond = Math.min(beyond ?? i, i);
			else seen[i]++;
		}
	}
	const first = seen.findIndex((n) => n !== 1);
	const problem =
		first >= 0
			? seen[first] === 0
				? `unit ${first} is read by nothing`
				: `unit ${first} is read ${seen[first]} times`
			: beyond !== null
				? `unit ${beyond} is past the end of ${length}`
				: null;
	expect(problem).toBeNull();
}
