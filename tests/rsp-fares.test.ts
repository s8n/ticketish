// SPDX-FileCopyrightText: 2026 ave
// SPDX-License-Identifier: MIT OR EUPL-1.2

/**
 * The fare code names. The lookups are tested on a table made up here, since
 * the real one is built from a feed that needs an account and may be absent.
 */
import { describe, expect, it } from 'vitest';
import {
	discountName,
	fareNames,
	loadFareNames,
	routeName,
	ticketTypeName
} from '../src/lib/tickets/rsp/fares.ts';

const NAMES = fareNames({
	ticketTypes: { ZZA: 'Test Anytime Single' },
	routes: { '00042': 'Test Route Via Somewhere' },
	discounts: { '007': 'Test Discount' }
});

describe('fare code names', () => {
	it('names a ticket type by its fare label', () => {
		expect(ticketTypeName(NAMES, 'ZZA')).toBe('Test Anytime Single');
		expect(ticketTypeName(NAMES, 'ZZB')).toBeNull();
		expect(ticketTypeName(NAMES, '')).toBeNull();
	});

	it('names a route by its padded code', () => {
		expect(routeName(NAMES, 42)).toBe('Test Route Via Somewhere');
		expect(routeName(NAMES, 43)).toBeNull();
	});

	it('names route 0 as any permitted, table or not', () => {
		expect(routeName(NAMES, 0)).toBe('Any permitted');
		expect(routeName(null, 0)).toBe('Any permitted');
		expect(routeName(fareNames({ routes: { '00000': 'Other' } }), 0)).toBe('Any permitted');
	});

	it('names a status discount by its padded code', () => {
		expect(discountName(NAMES, 7)).toBe('Test Discount');
		expect(discountName(NAMES, 8)).toBeNull();
		expect(discountName(null, 7)).toBeNull();
	});

	it('fills in the tables a file leaves out', () => {
		expect(fareNames({ routes: { '00001': 'A' } })).toEqual({
			ticketTypes: {},
			routes: { '00001': 'A' },
			discounts: {}
		});
		expect(fareNames(null)).toEqual({ ticketTypes: {}, routes: {}, discounts: {} });
	});

	it('loads, with or without the generated file', async () => {
		const names = await loadFareNames();
		expect(Object.keys(names).sort()).toEqual(['discounts', 'routes', 'ticketTypes']);
	});
});
