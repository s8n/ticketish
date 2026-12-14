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

export type HzppRouteTable = Record<string, number[]>;

interface RouteFile {
	default: { routes: HzppRouteTable };
}

export const loadHzppRoutes = lazyTable(() =>
	import('./routes.json').then((m) => (m as unknown as RouteFile).default.routes)
);

/** The UIC codes of the stations a route runs via, or null when unknown. */
export function hzppRouteStations(routes: HzppRouteTable | null, route: number | null): number[] | null {
	if (!route) return null;
	return routes?.[String(route)] ?? null;
}
