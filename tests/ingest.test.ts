// SPDX-FileCopyrightText: 2026 ave
// SPDX-License-Identifier: MIT OR EUPL-1.2

/**
 * A file can hold several barcodes, and one that a certain detector claims
 * and then fails to parse is broken rather than unrecognised. It is reported
 * as an error, and the others in the same file are still read.
 */
import { describe, expect, it } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { ingestFile } from '../src/lib/input/ingest.ts';

const passFile = (json: unknown) =>
	new File([zipSync({ 'pass.json': strToU8(JSON.stringify(json)) })], 'test.pkpass');

/** A pass file whose barcodes carry these messages, one each. */
function pass(...messages: string[]): File {
	return passFile({
		barcodes: messages.map((message) => ({
			format: 'PKBarcodeFormatQR',
			message,
			messageEncoding: 'iso-8859-1'
		}))
	});
}

describe('ingesting a file', () => {
	it('reports a broken barcode and still reads the rest', async () => {
		// "#UT" settles the format, and version 99 is not one there is
		const { tickets, errors } = await ingestFile(pass('#UT99' + '0'.repeat(40), 'hello'));
		expect(tickets.map((t) => t.container.kind)).toEqual(['text']);
		expect(errors).toHaveLength(1);
		expect(errors[0]).toMatch(/^test\.pkpass: .*version 99/);
	});

	it('reports a broken raw payload rather than throwing', async () => {
		const file = new File([strToU8('#UT99' + '0'.repeat(40))], 'broken.bin');
		const { tickets, errors } = await ingestFile(file);
		expect(tickets).toEqual([]);
		expect(errors[0]).toMatch(/^broken\.bin: /);
	});

	it('reads the older barcode key where the barcodes list is empty', async () => {
		const barcode = { format: 'PKBarcodeFormatQR', message: 'hello' };
		const { tickets, errors } = await ingestFile(passFile({ barcodes: [], barcode }));
		expect(errors).toEqual([]);
		expect(tickets).toHaveLength(1);
	});

	it('reads one ticket from a payload a pass offers in several symbologies', async () => {
		const barcodes = ['PKBarcodeFormatAztec', 'PKBarcodeFormatQR'].map((format) => ({
			format,
			message: 'hello'
		}));
		const { tickets } = await ingestFile(passFile({ barcodes }));
		// the first is the one the issuer prefers
		expect(tickets.map((t) => t.symbology?.format)).toEqual(['Aztec']);
	});
});
