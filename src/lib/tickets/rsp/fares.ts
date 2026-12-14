// SPDX-FileCopyrightText: 2026 ave
// SPDX-License-Identifier: MIT OR EUPL-1.2

/**
 * UK fare code names: ticket types by fare label, routes by route code and
 * status discounts by discount code, built from the RDG fares feed by
 * scripts/build-nlc-names.py into fares.json beside this file.
 *
 * The table is loaded on demand, like the NLC names. It is generated with the
 * feed's credentials, so a checkout can be without it: the import is a glob,
 * which finds nothing rather than failing the build, and the loader then
 * hands back empty tables so the view shows the codes.
 */
import { lazyTable } from '../lazy.ts';

export interface FareNames {
	/** Ticket type name by its three character code, the fare label. */
	ticketTypes: Record<string, string>;
	/** Route name by route code, zero padded to five digits. */
	routes: Record<string, string>;
	/** Status discount name by code, zero padded to three digits. */
	discounts: Record<string, string>;
}

const TABLE = import.meta.glob<Partial<FareNames>>('./fares.json', { import: 'default' });

/** Whatever of the three tables the file holds, the rest empty. */
export function fareNames(table: Partial<FareNames> | null | undefined): FareNames {
	return {
		ticketTypes: table?.ticketTypes ?? {},
		routes: table?.routes ?? {},
		discounts: table?.discounts ?? {}
	};
}

export const loadFareNames = lazyTable(async () => {
	const load = TABLE['./fares.json'];
	return fareNames(load ? await load() : null);
});

/** A route code as the table keys it and a ticket prints it, five digits. */
export const paddedRouteCode = (code: number) => String(code).padStart(5, '0');

/** A status discount code as the table keys it, three digits. */
export const paddedDiscountCode = (code: number) => String(code).padStart(3, '0');

/** The ticket type a fare label names, or null when the table does not know it. */
export function ticketTypeName(names: FareNames | null, code: string): string | null {
	return (code && names?.ticketTypes[code]) || null;
}

/**
 * The route a route code names. Route 0 carries no restriction, whatever the
 * table says or whether it has loaded.
 */
export function routeName(names: FareNames | null, code: number): string | null {
	if (code === 0) return 'Any permitted';
	return names?.routes[paddedRouteCode(code)] ?? null;
}

/** The status discount a discount code names, or null. */
export function discountName(names: FareNames | null, code: number): string | null {
	return names?.discounts[paddedDiscountCode(code)] ?? null;
}
