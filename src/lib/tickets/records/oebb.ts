// SPDX-FileCopyrightText: 2026 ave
// SPDX-License-Identifier: MIT OR EUPL-1.2

/**
 * ÖBB issuer record "118199".
 *
 * A small JSON object carrying the validity window, with German initials for
 * keys: V for "von" and B for "bis", each YYMMDDHHMM. The timestamps are UTC,
 * which was established by comparing one against the local time printed on
 * the same ticket: an hour apart, Austria in winter.
 *
 * Z lists the trains the ticket is for, separated by semicolons, each a
 * train number with the carriage after a colon where there is one. That
 * layout is zuegli's reading (main/uic/oebb.py); the code here is our own.
 */
import { registerRecordParser } from '../registry.ts';
import type { RawRecord } from '../types.ts';
import { fmtZoned } from '../format.ts';

export interface OebbTrain {
	train: string;
	carriage: string | null;
	/** Anything after a second colon, which no reading names yet. */
	rest: string | null;
}

export interface OebbRecord {
	/** ISO UTC timestamps */
	validFrom: string | null;
	validUntil: string | null;
	trains: OebbTrain[];
	/** Anything else the record carried, so nothing is silently dropped. */
	extra: Record<string, string>;
}

/**
 * True when the record carried nothing at all. ÖBB does issue a bare "{}"
 * here, and without saying so the view would just be a gap above the raw
 * record, reading as a parser that gave up rather than an empty record.
 */
export function isEmptyOebb(data: OebbRecord): boolean {
	return (
		!data.validFrom &&
		!data.validUntil &&
		data.trains.length === 0 &&
		Object.keys(data.extra).length === 0
	);
}

/** YYMMDDHHMM to an ISO UTC timestamp. */
function parseTimestamp(value: string): string | null {
	const m = value.match(/^(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/);
	if (!m) return null;
	const [, yy, month, day, hour, minute] = m;
	return `20${yy}-${month}-${day}T${hour}:${minute}:00Z`;
}

function parseTrains(value: string): OebbTrain[] {
	return value
		.split(';')
		.filter((t) => t.trim() !== '')
		.map((t) => {
			const [train, carriage, ...rest] = t.split(':');
			return { train, carriage: carriage || null, rest: rest.length ? rest.join(':') : null };
		});
}

function parseOebb(record: RawRecord): OebbRecord {
	const text = new TextDecoder('utf-8').decode(record.data).replace(/\0+$/, '').trim();
	const raw = JSON.parse(text) as Record<string, unknown>;

	const extra: Record<string, string> = {};
	for (const [key, value] of Object.entries(raw)) {
		if (key === 'V' || key === 'B') continue;
		if (key === 'Z' && typeof value === 'string') continue;
		extra[key] = String(value);
	}

	return {
		validFrom: typeof raw.V === 'string' ? parseTimestamp(raw.V) : null,
		validUntil: typeof raw.B === 'string' ? parseTimestamp(raw.B) : null,
		trains: typeof raw.Z === 'string' ? parseTrains(raw.Z) : [],
		extra
	};
}

/** Format an ISO UTC timestamp in Austrian local time, as printed on the ticket. */
export const fmtVienna = (iso: string | null) => fmtZoned(iso, 'Europe/Vienna');

registerRecordParser({
	kind: 'oebb',
	matches: (id) => id === '118199',
	parse: parseOebb
});
