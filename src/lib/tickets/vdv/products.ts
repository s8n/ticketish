// SPDX-FileCopyrightText: 2026 ave
// SPDX-License-Identifier: MIT OR EUPL-1.2

/**
 * VDV product names, merged from the vendored tariff data by
 * scripts/build-vdv-products.py. Loaded on demand so the table stays out of
 * the main bundle.
 */
import { lazyTable } from '../lazy.ts';

export const loadVdvProducts = lazyTable(() =>
	import('./products.json').then((m) => (m.default as { products: Record<string, string> }).products)
);

// The Deutschlandticket family has nationwide product numbers that every
// organisation issues under, so they are named whichever organisation the
// ticket comes from. Numbers from zuegli's product_name.
const NATIONWIDE: Record<number, string> = {
	9999: 'Deutschlandticket',
	9998: 'Deutschlandjobticket',
	9997: 'Startkarte Deutschlandticket',
	9996: 'Deutschlandsemesterticket',
	9995: 'Deutschlandschülerticket'
};

/**
 * Product name for an organisation/product pair: the table's entry, else
 * the nationwide name for a Deutschlandticket number.
 */
export function vdvProductName(
	products: Record<string, string> | null,
	orgId: number,
	productNumber: number
): string | undefined {
	return products?.[`${orgId}_${productNumber}`] ?? NATIONWIDE[productNumber];
}
