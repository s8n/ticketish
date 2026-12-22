// SPDX-FileCopyrightText: 2026 ave
// SPDX-License-Identifier: MIT OR EUPL-1.2

/**
 * Remembering a signing identity in a browser that will not store its key.
 * IndexedDB is stood in for by the few calls the store makes.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { credentials } from '../src/lib/wallet/credentials.svelte.ts';
import type { GoogleIssuer } from '../src/lib/wallet/google.ts';

/** A request that succeeds with `result` once its handlers are in place. */
function request<T>(result: T) {
	const req = { result, onsuccess: null as (() => void) | null };
	queueMicrotask(() => req.onsuccess?.());
	return req;
}

afterEach(() => vi.unstubAllGlobals());

describe('remembered wallet credentials', () => {
	it('goes on without storing when the browser cannot clone the key', async () => {
		const store = {
			delete: () => request(undefined),
			put: () => {
				throw new DOMException('could not be cloned', 'DataCloneError');
			}
		};
		const db = { transaction: () => ({ objectStore: () => store }), close: () => {} };
		vi.stubGlobal('indexedDB', { open: () => request(db), deleteDatabase: () => request(null) });

		await credentials.setRemember(true);
		const issuer: GoogleIssuer = {
			issuerId: '1',
			serviceAccountEmail: 'test@example.invalid',
			key: {} as CryptoKey
		};
		const outcome = credentials.setGoogle(issuer).then(() => 'saved');
		const timeout = new Promise((resolve) => setTimeout(resolve, 500, 'hung'));
		expect(await Promise.race([outcome, timeout])).toBe('saved');
		expect(credentials.google?.issuerId).toBe('1');
		await credentials.forget();
	});
});
