// SPDX-FileCopyrightText: 2026 ave
// SPDX-License-Identifier: MIT OR EUPL-1.2

/**
 * MÁV's own station numbering, which version 5 and later barcodes carry in
 * place of UIC codes. It is the utas.hu station id, and stations.json is
 * built from the items Wikidata records it on by
 * scripts/build-mav-stations.py. Loaded on demand, since only a Hungarian
 * ticket needs it; a code it does not hold is shown as issued.
 */
import { lazyTable } from '../lazy.ts';

interface StationEntry {
	name: string;
	/** Where the identification comes from. */
	source: string;
}

/** Corrections to the generated table, each with a source. Empty. */
const OVERRIDES: Record<string, StationEntry> = {};

export type MavStationTable = Record<string, string>;

interface StationFile {
	default: { stations: MavStationTable };
}

export const loadMavStations = lazyTable(() =>
	import('./stations.json').then((m) => (m as unknown as StationFile).default.stations)
);

/** The station's name, or null when nothing here knows the id. */
export function mavStationName(names: MavStationTable | null, id: number): string | null {
	if (!id) return null;
	return OVERRIDES[id]?.name ?? names?.[id] ?? null;
}
