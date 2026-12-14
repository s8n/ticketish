// SPDX-FileCopyrightText: 2026 ave
// SPDX-License-Identifier: MIT OR EUPL-1.2

/** VDV product names: the merged tariff table, then the nationwide numbers. */
import { describe, expect, it } from 'vitest';
import { loadVdvProducts, vdvProductName } from '../src/lib/tickets/vdv/products.ts';

describe('vdvProductName', () => {
	it('names the Deutschlandticket numbers for any organisation', async () => {
		const products = await loadVdvProducts();
		// an organisation number no tariff table has
		expect(vdvProductName(products, 1, 9999)).toBe('Deutschlandticket');
		expect(vdvProductName(products, 1, 9998)).toBe('Deutschlandjobticket');
		expect(vdvProductName(products, 1, 9997)).toBe('Startkarte Deutschlandticket');
		expect(vdvProductName(products, 1, 9996)).toBe('Deutschlandsemesterticket');
		expect(vdvProductName(products, 1, 9995)).toBe('Deutschlandschülerticket');
		expect(vdvProductName(products, 1, 9994)).toBeUndefined();
	});

	it('names them before the table has loaded', () => {
		expect(vdvProductName(null, 1, 9999)).toBe('Deutschlandticket');
	});
});
