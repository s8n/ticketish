// SPDX-FileCopyrightText: 2026 ave
// SPDX-License-Identifier: MIT OR EUPL-1.2

import { registerRecordParser, type RecordContext } from '../registry.ts';
import type { RawRecord } from '../types.ts';
import { ascii } from '../bytes.ts';
import { localInZone } from '../format.ts';

export interface HeadData {
	distributingRics: number;
	ticketId: string;
	/**
	 * When the ticket was issued. An instant ending in Z where the issuer is
	 * known to write UTC, otherwise the wall clock as written.
	 */
	issuedAt: string | null;
	/**
	 * The zone `issuedAt` is read in: where a UTC stamp is shown, or which
	 * local clock a wall clock was read off. Null where the issuer is not in
	 * `HEAD_CLOCKS`, since the field itself does not say.
	 */
	issuedZone: string | null;
	flags: { internationalTicket: boolean; editedByAgent: boolean; specimen: boolean };
	/** Specimen bit is set but the issuer is known to misuse the flags field. */
	specimenSuspect: boolean;
	language: string;
	secondLanguage: string | null;
}

// NS (1084) home-print tickets carry flags "6" (edited-by-agent + specimen)
// on genuine tickets, so the specimen bit can't be trusted from them.
const UNRELIABLE_SPECIMEN_RICS = new Set([1084, 1184]);

interface HeadClock {
	/** True where the stamp is UTC, false where it is the local wall clock. */
	utc: boolean;
	/** The issuer's zone, which a UTC stamp is shown in. */
	zone: string;
	source: string;
}

/**
 * Which clock each distributor writes the issuing time in, keyed by the
 * distributing RICS. 918.3 does not say, and issuers differ: some write UTC,
 * some their own local time. An issuer not listed here has its time shown as
 * written and labelled as having no stated zone.
 */
export const HEAD_CLOCKS: Record<number, HeadClock> = {
	80: {
		utc: false,
		zone: 'Europe/Berlin',
		source: 'DB Muster tickets: an hour or two ahead of the FCB issuing time, which is UTC'
	},
	1080: {
		utc: false,
		zone: 'Europe/Berlin',
		source: 'DB Muster tickets: an hour or two ahead of the FCB issuing time, which is UTC'
	},
	1084: { utc: false, zone: 'Europe/Amsterdam', source: 'zuegli, main/uic/util.py' },
	1184: { utc: false, zone: 'Europe/Amsterdam', source: 'zuegli, main/uic/util.py' },
	1181: {
		utc: true,
		zone: 'Europe/Vienna',
		source: 'an ÖBB ticket printing the issuing time an hour later, in winter'
	},
	1182: {
		utc: false,
		zone: 'Europe/Luxembourg',
		source: 'a CFL ticket printing a validity a minute after it, in local time'
	}
};

function parseHead(record: RawRecord, ctx: RecordContext): HeadData {
	const d = record.data;
	if (d.length !== 41) throw new Error(`U_HEAD length ${d.length}, expected 41`);
	const distributingRics = parseInt(ascii(d.subarray(0, 4)), 10);
	const ticketId = ascii(d.subarray(4, 24)).replace(/\0+$/, '').trim();
	// DDMMYYYYHHMM, in whichever clock the distributor keeps
	const ts = ascii(d.subarray(24, 36));
	const clock = HEAD_CLOCKS[distributingRics];
	let issuedAt: string | null = null;
	if (/^\d{12}$/.test(ts)) {
		issuedAt = `${ts.slice(4, 8)}-${ts.slice(2, 4)}-${ts.slice(0, 2)}T${ts.slice(8, 10)}:${ts.slice(10, 12)}`;
		if (clock?.utc) issuedAt += ':00Z';
	}
	// Flag byte is usually the ASCII digit, but some issuers write it raw.
	const flagByte = d[36];
	const flags = (flagByte & 0x30) === 0x30 ? parseInt(String.fromCharCode(flagByte), 10) : flagByte;
	const specimen = !!(flags & 4);
	const specimenSuspect =
		specimen &&
		(UNRELIABLE_SPECIMEN_RICS.has(distributingRics) ||
			(ctx.issuerRics !== undefined && UNRELIABLE_SPECIMEN_RICS.has(ctx.issuerRics)));
	return {
		distributingRics,
		ticketId,
		issuedAt,
		issuedZone: clock?.zone ?? null,
		flags: {
			internationalTicket: !!(flags & 1),
			editedByAgent: !!(flags & 2),
			specimen
		},
		specimenSuspect,
		language: ascii(d.subarray(37, 39)).trim(),
		secondLanguage: ascii(d.subarray(39, 41)).replace(/\0/g, '').trim() || null
	};
}

/**
 * The issuing time as the issuer's local wall clock, YYYY-MM-DDTHH:MM, with
 * the zone it is in, or null for the zone where the issuer is not known.
 */
export function headIssuedLocal(head: HeadData): { local: string; zone: string | null } | null {
	if (!head.issuedAt) return null;
	if (head.issuedAt.endsWith('Z') && head.issuedZone) {
		const local = localInZone(Date.parse(head.issuedAt), head.issuedZone);
		if (local) return { local: local.local, zone: head.issuedZone };
	}
	return { local: head.issuedAt.slice(0, 16), zone: head.issuedZone };
}

registerRecordParser({
	kind: 'head',
	matches: (id) => id === 'U_HEAD',
	parse: parseHead
});
