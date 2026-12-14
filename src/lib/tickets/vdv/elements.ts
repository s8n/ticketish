// SPDX-FileCopyrightText: 2026 ave
// SPDX-License-Identifier: MIT OR EUPL-1.2

/**
 * The VDV-KA product data elements: their names, and the part of reading one
 * that a VDV barcode and DB's 0080VU record share. Written here from the
 * VDV-KA spec table as reproduced in the KCD eTicketinfo app, so it is on the
 * default licence and both parsers can import it; vdv.ts is a zuegli port
 * and EUPL-1.2 only, so nothing on the default licence imports from it.
 */
import { hex } from '../bytes.ts';
import { parseSpatialValidity, type VdvSpatialValidity } from './spatial.ts';
import type { TlvItem } from './tlv.ts';

/** The element tags, with the German names the spec table gives beside each. */
const PRODUCT_ELEMENT_NAMES: Record<number, string> = {
	0xc7: 'Info text', // Infotext
	0xd6: 'Secure element ID', // ID_MG
	0xd7: 'Identification medium', // Identifikationsmedium
	0xd8: 'Line trip', // Linienfahrtnummer
	0xd9: 'Alternative spatial validity', // Liste_alternativer_Geltungsbereich
	0xda: 'Basic data', // Grundlegende_Daten
	0xdb: 'Passenger data', // Fahrgast
	0xdc: 'Spatial validity', // Liste_originaerer_Geltungsbereich
	0xdd: 'Line', // Linie
	0xde: 'Product owner data' // PV_Container
};

export const vdvElementName = (tag: number): string =>
	PRODUCT_ELEMENT_NAMES[tag] ?? `Element 0x${tag.toString(16)}`;

/** One product data element, named, with its spatial validity read where it is one. */
export interface VdvElement {
	tag: number;
	name: string;
	/** The original (0xDC) or alternative (0xD9) spatial validity. */
	spatial?: VdvSpatialValidity;
	hex: string;
}

export function readVdvElement(item: TlvItem): VdvElement {
	return {
		tag: item.tag,
		name: vdvElementName(item.tag),
		spatial:
			item.tag === 0xdc || item.tag === 0xd9
				? (parseSpatialValidity(item.value) ?? undefined)
				: undefined,
		hex: hex(item.value)
	};
}
