// SPDX-FileCopyrightText: 2026 ave
// SPDX-License-Identifier: MIT OR EUPL-1.2

/**
 * The VDV-KA Flächenelement: the spatial validity a product carries in its
 * 0xDC element (Liste_originaerer_Geltungsbereich) and, with the same layout,
 * in 0xD9 (Liste_alternativer_Geltungsbereich). DB's 0080VU record carries
 * the same element for the Verbund products it sells.
 *
 * Written here from the layout in the VDV-KA spec table as reproduced in the
 * KCD eTicketinfo app, which names the variants, their fields and the width
 * of each, with zuegli's SpatialValidity read to cross check the field order.
 * No code is ported from either.
 *
 * The element is one byte typDefinition, two bytes organisationID_PV (0
 * meaning the product's own organisation), then a body that the type picks.
 * Types come in groups of four per variant. KCD knows the first of each
 * group with three byte IDs and the last with two byte IDs (variant D also
 * the third, with two), and those are what is read here; the codes it does
 * not know stay as raw bytes rather than being guessed at. zuegli reads some
 * two byte types little-endian, but DB's published Muster Länder-Tickets
 * (type 0x10) only read as the right Land big-endian, so every ID here is
 * big-endian.
 */
import { beUint, hex } from '../bytes.ts';

export type SpatialVariant = 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G' | 'H' | 'I' | 'J' | 'K' | 'L' | 'M';

export interface VdvSpatialValidity {
	typeCode: number;
	/** Null for a type the table does not know. */
	variant: SpatialVariant | null;
	/** organisationID_PV as written: 0 stands for the product's organisation. */
	orgId: number;
	/** Raumnummer */
	area?: number;
	/** VonTP */
	from?: number;
	/** NachTP */
	to?: number;
	/** UeberTP */
	via?: number[];
	/** TP: tariff points or areas, the whole list valid */
	points?: number[];
	/** Starthaltestelle */
	startStop?: number;
	/** Zielhaltestelle */
	destinations?: number[];
	/** Bitleiste: the indices of the set bits, the first byte's top bit being 0. */
	bits?: number[];
	bitsHex?: string;
	/** The body of a variant whose structure is not decoded, or a malformed one. */
	rawHex?: string;
}

type Field = 'area' | 'from' | 'to' | 'via' | 'points' | 'startStop' | 'destinations' | 'bits';

interface Layout {
	variant: SpatialVariant;
	/** Width of each ID in bytes. */
	width: 2 | 3;
	/** Fields in order; a list field takes the rest of the IDs. */
	fields: Field[];
}

const A: Field[] = ['area', 'from', 'to', 'via'];
const B: Field[] = ['area', 'points'];
const C: Field[] = ['from', 'to', 'via'];
const D: Field[] = ['points'];
// E to H are A to D with a start stop in front. KCD confirms the start stop
// for all four and the full field list for H; the rest follows the pattern,
// which zuegli also reads.
const E: Field[] = ['startStop', ...A];
const F: Field[] = ['startStop', ...B];
const G: Field[] = ['startStop', ...C];
const H: Field[] = ['startStop', ...D];
const I: Field[] = ['startStop', 'destinations'];
const J: Field[] = ['bits'];
const K: Field[] = ['startStop', 'bits'];

const LAYOUTS: Record<number, Layout> = {
	0x01: { variant: 'A', width: 3, fields: A },
	0x04: { variant: 'A', width: 2, fields: A },
	0x05: { variant: 'B', width: 3, fields: B },
	0x08: { variant: 'B', width: 2, fields: B },
	0x09: { variant: 'C', width: 3, fields: C },
	0x0c: { variant: 'C', width: 2, fields: C },
	0x0d: { variant: 'D', width: 3, fields: D },
	0x0f: { variant: 'D', width: 2, fields: D },
	0x10: { variant: 'D', width: 2, fields: D },
	0x11: { variant: 'E', width: 3, fields: E },
	0x14: { variant: 'E', width: 2, fields: E },
	0x15: { variant: 'F', width: 3, fields: F },
	0x18: { variant: 'F', width: 2, fields: F },
	0x19: { variant: 'G', width: 3, fields: G },
	0x1c: { variant: 'G', width: 2, fields: G },
	0x1d: { variant: 'H', width: 3, fields: H },
	0x20: { variant: 'H', width: 2, fields: H },
	0x21: { variant: 'I', width: 3, fields: I },
	0x24: { variant: 'I', width: 2, fields: I },
	// J's bit list has no IDs before it, so its width is moot
	0x25: { variant: 'J', width: 3, fields: J },
	0x28: { variant: 'J', width: 2, fields: J },
	0x29: { variant: 'K', width: 3, fields: K },
	0x2c: { variant: 'K', width: 2, fields: K }
};

/** L and M are lists of IDs whose meaning the table does not give. */
const RAW_VARIANTS: Record<number, SpatialVariant> = { 0x31: 'L', 0x32: 'L', 0x33: 'M', 0x34: 'M' };

const LIST_FIELDS = new Set<Field>(['via', 'points', 'destinations']);

function setBits(data: Uint8Array): number[] {
	const out: number[] = [];
	data.forEach((byte, i) => {
		for (let b = 0; b < 8; b++) if (byte & (0x80 >> b)) out.push(i * 8 + b);
	});
	return out;
}

/** Decode a Flächenelement, or null when it is too short to have a header. */
export function parseSpatialValidity(data: Uint8Array): VdvSpatialValidity | null {
	if (data.length < 3) return null;
	const typeCode = data[0];
	const orgId = beUint(data, 1, 3);
	const body = data.subarray(3);
	const layout = LAYOUTS[typeCode];
	if (!layout) {
		return { typeCode, variant: RAW_VARIANTS[typeCode] ?? null, orgId, rawHex: hex(body) };
	}

	const out: VdvSpatialValidity = { typeCode, variant: layout.variant, orgId };
	let offset = 0;
	for (const field of layout.fields) {
		if (field === 'bits') {
			const bits = body.subarray(offset);
			out.bits = setBits(bits);
			out.bitsHex = hex(bits);
			offset = body.length;
		} else if (LIST_FIELDS.has(field)) {
			const ids: number[] = [];
			for (; offset + layout.width <= body.length; offset += layout.width) {
				ids.push(beUint(body, offset, offset + layout.width));
			}
			out[field as 'via' | 'points' | 'destinations'] = ids;
		} else {
			if (offset + layout.width > body.length) break;
			out[field as 'area' | 'from' | 'to' | 'startStop'] = beUint(body, offset, offset + layout.width);
			offset += layout.width;
		}
	}
	// a body that does not divide into whole IDs is not this layout
	if (offset !== body.length) return { typeCode, variant: layout.variant, orgId, rawHex: hex(body) };
	return out;
}

/**
 * What the IDs mean for the organisations where that is known. Everywhere
 * else they are an organisation's own tariff point and area numbers, shown
 * as numbers.
 */
interface IdMeaning {
	/** What an ID is, for the label. */
	kind?: string;
	name?: (id: number) => string | undefined;
	/** Name for a bit in the bit list. */
	bit?: (index: number) => string;
	source: string;
}

// The Länder in alphabetical order after 1 for the whole of Germany. DB's
// Muster Länder-Tickets carry 1 (Quer-durchs-Land), 3, 12, 13, 15, 16 and 17
// for Bayern, Rheinland-Pfalz, Saarland, Sachsen-Anhalt, Schleswig-Holstein
// and Thüringen, which fixes the order; the others are read off it.
const LAENDER = [
	'Deutschland',
	'Baden-Württemberg',
	'Bayern',
	'Berlin',
	'Brandenburg',
	'Bremen',
	'Hamburg',
	'Hessen',
	'Mecklenburg-Vorpommern',
	'Niedersachsen',
	'Nordrhein-Westfalen',
	'Rheinland-Pfalz',
	'Saarland',
	'Sachsen',
	'Sachsen-Anhalt',
	'Schleswig-Holstein',
	'Thüringen'
];

const ID_MEANINGS: Record<number, IdMeaning> = {
	5000: {
		kind: 'Land',
		name: (id) => LAENDER[id - 1],
		source: 'DB Muster Länder-Tickets'
	},
	// The City-Ticket's area is the station it is sold for, by the same DB
	// station number (IBNR) 0080BL carries, not the UIC location code.
	6262: { kind: 'DB station number (IBNR)', source: 'DB Muster City-Tickets' },
	// MVG's zone bit list: the first bit is zone M, then zones 1 onwards, which
	// is how an AirportPLUS ticket that prints "Zone M-6" reads.
	6292: { bit: (i) => (i === 0 ? 'M' : String(i)), source: 'MVG ticket samples' }
};

/** Join consecutive runs, so 0..6 reads M-6 rather than seven names. */
function runs(indices: number[], name: (i: number) => string): string {
	const parts: string[] = [];
	for (let i = 0; i < indices.length; ) {
		let j = i;
		while (j + 1 < indices.length && indices[j + 1] === indices[j] + 1) j++;
		parts.push(j - i >= 2 ? `${name(indices[i])}-${name(indices[j])}` : indices.slice(i, j + 1).map(name).join(', '));
		i = j + 1;
	}
	return parts.join(', ');
}

export interface SpatialRow {
	label: string;
	value: string;
}

/**
 * The element as label and value pairs, in the order the fields are written.
 * `productOrgId` resolves an organisationID_PV of 0.
 */
export function spatialRows(s: VdvSpatialValidity, productOrgId?: number): SpatialRow[] {
	const org = s.orgId || productOrgId || 0;
	const meaning = ID_MEANINGS[org];
	const id = (n: number) => {
		if (n === 0) return '–';
		const name = meaning?.name?.(n);
		return name ? `${name} (${n})` : String(n);
	};
	const list = (ns: number[]) => (ns.length ? ns.map(id).join(', ') : '–');
	const kind = meaning?.kind;

	const rows: SpatialRow[] = [
		{ label: 'Type', value: `${s.variant ? `Variante ${s.variant}` : 'unknown'} (0x${s.typeCode.toString(16).padStart(2, '0')})` }
	];
	if (s.area !== undefined) rows.push({ label: kind ? `Area (${kind})` : 'Area', value: id(s.area) });
	if (s.startStop !== undefined) rows.push({ label: 'Start stop', value: id(s.startStop) });
	if (s.from !== undefined) rows.push({ label: 'From', value: id(s.from) });
	if (s.via !== undefined && s.via.length) rows.push({ label: 'Via', value: list(s.via) });
	if (s.to !== undefined) rows.push({ label: 'To', value: id(s.to) });
	if (s.points !== undefined) {
		rows.push({ label: kind ? `Valid in (${kind})` : 'Valid in', value: list(s.points) });
	}
	if (s.destinations !== undefined) rows.push({ label: 'Destinations', value: list(s.destinations) });
	if (s.bits !== undefined) {
		const name = meaning?.bit ?? String;
		rows.push({
			label: meaning?.bit ? 'Zones' : 'Bit list',
			value: `${s.bits.length ? runs(s.bits, name) : '–'} (${s.bitsHex})`
		});
	}
	if (s.rawHex !== undefined) rows.push({ label: 'Data', value: s.rawHex || '–' });
	return rows;
}
