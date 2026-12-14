// SPDX-FileCopyrightText: 2026 ave
// SPDX-License-Identifier: MIT OR EUPL-1.2

/**
 * The stations an HŽPP route number runs via.
 *
 * routes.json is built by scripts/build-hzpp-routes.py from zuegli's route
 * table and is EUPL-1.2 for that reason; this loader is ours. The table is
 * loaded on demand, since only a Croatian ticket with a route needs it, and
 * a route it does not hold is shown by its number.
 */
import { lazyTable } from '../lazy.ts';
import { uicStationLabel, type StationTable } from '../stations.ts';

export type HzppRouteTable = Record<string, number[]>;

interface RouteEntry {
	/** The UIC codes of the stations the route runs via, in order. */
	stations: number[];
	/** Where the correction comes from. */
	source: string;
}

/** Corrections to the generated table, each with a source. Empty. */
const OVERRIDES: Record<string, RouteEntry> = {};

interface RouteFile {
	default: { routes: HzppRouteTable };
}

export const loadHzppRoutes = lazyTable(() =>
	import('./routes.json').then((m) => (m as unknown as RouteFile).default.routes)
);

/** The UIC codes of the stations a route runs via, or null when unknown. */
export function hzppRouteStations(routes: HzppRouteTable | null, route: number | null): number[] | null {
	if (!route) return null;
	return OVERRIDES[route]?.stations ?? routes?.[String(route)] ?? null;
}

/**
 * The stations a route runs via, by name where the station table has one,
 * with the route number beside them; the number alone where the route table
 * does not hold it, and null for no route.
 */
export function hzppVia(
	routes: HzppRouteTable | null,
	stations: StationTable | null,
	route: number | null
): string | null {
	if (!route) return null;
	const stops = hzppRouteStations(routes, route);
	if (!stops?.length) return `route ${route}`;
	return `${stops.map((id) => uicStationLabel(stations, id)).join(' · ')} (route ${route})`;
}
