// SPDX-FileCopyrightText: 2026 ave
// SPDX-License-Identifier: MIT OR EUPL-1.2

/**
 * Hands zxing-wasm its binaries from node_modules before any test runs.
 *
 * Left to itself the package fetches them from a CDN in Node just as it does
 * in a browser, so a test that decodes or encodes would need the network and
 * fail without it. The app points both modules at its own bundled copies;
 * this does the same for the tests, reading the files the package ships.
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { prepareZXingModule as prepareReader } from 'zxing-wasm/reader';
import { prepareZXingModule as prepareWriter } from 'zxing-wasm/writer';

const require = createRequire(import.meta.url);

/** The bytes of a binary the package ships, found the way Node resolves it. */
const binary = (path: string) => {
	const bytes = readFileSync(require.resolve(path));
	return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
};

prepareReader({ overrides: { wasmBinary: binary('zxing-wasm/reader/zxing_reader.wasm') } });
prepareWriter({ overrides: { wasmBinary: binary('zxing-wasm/writer/zxing_writer.wasm') } });
