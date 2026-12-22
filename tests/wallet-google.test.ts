// SPDX-FileCopyrightText: 2026 ave
// SPDX-License-Identifier: MIT OR EUPL-1.2

/**
 * Google Wallet, where the interesting part is what is promised rather than
 * what is produced.
 *
 * A binary payload goes into the barcode string one character per byte, which
 * is undocumented on Google's side: it works because other issuers do it and
 * Google reads it back the same way. So the tests check that the bytes are
 * written the way that convention requires, and that the pass comes with the
 * caveats saying it might stop being true.
 */
import { describe, expect, it } from 'vitest';
import { createVerify, generateKeyPairSync } from 'node:crypto';
import {
	buildGenericObject,
	buildPassPayload,
	buildSaveLink,
	buildTransitObject,
	googleCaveats,
	googlePassKind,
	googleProblem,
	loadGoogleIssuer,
	MAX_JWT_LENGTH,
	SAFE_JWT_LENGTH,
	transitLogoUri
} from '../src/lib/wallet/google.ts';
import type { TripSummary } from '../src/lib/wallet/trip.ts';
import type { BarcodeSymbology } from '../src/lib/tickets/types.ts';
import { ascii } from './helpers/build.ts';

const AZTEC: BarcodeSymbology = { format: 'Aztec' };
const QR: BarcodeSymbology = { format: 'QRCode' };

const trip: TripSummary = {
	shape: 'journey',
	issuer: 'Test Railways',
	product: 'Advance single',
	from: 'Alpha',
	to: 'Beta',
	train: '1234',
	departure: '2026-09-01T08:15',
	ticketId: 'TKT1',
	details: [{ label: 'Fare', value: 'Advance' }]
};

function serviceAccount() {
	const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
	return {
		json: JSON.stringify({
			type: 'service_account',
			client_email: 'passes@example.iam.gserviceaccount.com',
			private_key: privateKey.export({ format: 'pem', type: 'pkcs8' })
		}),
		publicKeyPem: publicKey.export({ format: 'pem', type: 'spki' }) as string
	};
}

describe('what Google Wallet will and will not take', () => {
	it('refuses a symbology it cannot draw, which is the only hard stop', () => {
		expect(googleProblem({ format: 'DataMatrix' })).toMatch(/cannot show/);
		expect(googleProblem(undefined)).toMatch(/did not come from a barcode/);
	});

	it('accepts a binary payload, with what could go wrong attached', () => {
		// a zlib stream starts 0x78 0x9c: not text, and nothing in Google's
		// documentation says what happens to it
		const payload = new Uint8Array([0x23, 0x55, 0x54, 0x78, 0x9c, 0xff, 0x00]);
		expect(googleProblem(AZTEC)).toBeNull();
		const caveats = googleCaveats(payload);
		expect(caveats.length).toBeGreaterThan(0);
		expect(caveats[0]).toMatch(/undocumented|documents no encoding/);
		expect(caveats.join(' ')).toMatch(/scan the finished pass back/i);
	});

	it('writes them as sentences, since they are shown as a list', async () => {
		const { json } = serviceAccount();
		const issuer = await loadGoogleIssuer(json, '333');
		const payload = Uint8Array.from({ length: 414 }, (_, i) => (i * 37 + 11) % 256);
		const { warnings } = await buildSaveLink(trip, payload, AZTEC, issuer);
		for (const warning of warnings) {
			expect(warning[0]).toBe(warning[0].toUpperCase());
			expect(warning.endsWith('.')).toBe(true);
		}
	});

	it('says nothing about a payload that is text all the way through', () => {
		expect(googleProblem(AZTEC)).toBeNull();
		expect(googleProblem(QR)).toBeNull();
		expect(googleCaveats(ascii('SOMETICKET123'))).toEqual([]);
	});

	it('will not build a link for a symbology it refused', async () => {
		const { json } = serviceAccount();
		const issuer = await loadGoogleIssuer(json, '3388000000022000000');
		await expect(
			buildSaveLink(trip, ascii('TICKET'), { format: 'DataMatrix' }, issuer)
		).rejects.toThrow(/cannot show/);
	});
});

describe('the issuer credentials', () => {
	it('reads a service account key file', async () => {
		const { json } = serviceAccount();
		const issuer = await loadGoogleIssuer(json, ' 3388000000022000000 ');
		expect(issuer.issuerId).toBe('3388000000022000000');
		expect(issuer.serviceAccountEmail).toBe('passes@example.iam.gserviceaccount.com');
	});

	it('says what is wrong with a file that is not one', async () => {
		await expect(loadGoogleIssuer('not json', '1')).rejects.toThrow(/service account/);
		await expect(loadGoogleIssuer('{}', '1')).rejects.toThrow(/private_key/);
	});

	it('insists the issuer ID is the number from the console', async () => {
		const { json } = serviceAccount();
		await expect(loadGoogleIssuer(json, 'my-issuer')).rejects.toThrow(/number/);
	});
});

const ORIGIN = 'https://ticketish.example';

const periodTrip: TripSummary = {
	shape: 'period',
	issuer: 'Test Verbund',
	product: 'Test area pass',
	validFrom: '2026-09-01T00:00',
	validUntil: '2026-09-30T23:59',
	ticketId: '4242',
	details: []
};

describe('which shape of pass a trip becomes', () => {
	it('makes a journey a transit pass, where Google lays out the route itself', () => {
		expect(googlePassKind(trip, ORIGIN)).toBe('transit');
	});

	it('makes anything without a route a generic pass', () => {
		expect(googlePassKind(periodTrip, ORIGIN)).toBe('generic');
		expect(googlePassKind({ ...trip, to: undefined }, ORIGIN)).toBe('generic');
	});

	it('falls back to generic where Google could not fetch a logo', () => {
		// a transit class needs one, and Google fetches it over the network
		expect(transitLogoUri('http://localhost:5173')).toBeNull();
		expect(transitLogoUri(undefined)).toBeNull();
		expect(transitLogoUri(ORIGIN)).toBe(`${ORIGIN}/icons/icon-192.png`);
		expect(googlePassKind(trip, 'http://localhost:5173')).toBe('generic');
	});
});

describe('the transit pass', () => {
	/** A journey with everything a leg can hold. */
	const seated: TripSummary = { ...trip, passenger: 'A Traveller', coach: '7', seat: '41' };
	const object = () => buildTransitObject(seated, ascii('TICKET'), AZTEC, '333');
	const localized = (value: unknown) =>
		(value as { defaultValue: { value: string } }).defaultValue.value;

	it('puts the journey in the leg, where Google renders it as a journey', () => {
		const leg = object().ticketLeg;
		expect(localized(leg.originName)).toBe('Alpha');
		expect(localized(leg.destinationName)).toBe('Beta');
		expect(localized(leg.transitOperatorName)).toBe('Test Railways');
		// no offset: these formats do not say which zone their clock is in
		expect(leg.departureDateTime).toBe('2026-09-01T08:15:00');
		// carriage is the vehicle, the coach belongs to the seat
		expect(leg.carriage).toBe('1234');
		expect(leg.ticketSeat).toMatchObject({ coach: '7', seat: '41' });
	});

	it('does not repeat in the rows what the leg already shows', () => {
		const ids = object().textModulesData.map((r) => r.id);
		for (const covered of ['train', 'departs', 'class', 'coach', 'seat']) {
			expect(ids).not.toContain(covered);
		}
		// what the leg has no place for is still there
		expect(ids).toContain('detail0');
	});

	it('names the passenger and the ticket in the fields meant for them', () => {
		const o = object();
		expect(o.ticketNumber).toBe('TKT1');
		expect(o.passengerNames).toBe('A Traveller');
		// the API refuses names without a count beside them
		expect(o.passengerType).toBe('SINGLE_PASSENGER');
		expect(o.tripType).toBe('ONE_WAY');
	});

	it('leaves out the passenger count when there is no name to count', () => {
		const anonymous = buildTransitObject(trip, ascii('TICKET'), AZTEC, '333');
		expect(anonymous.passengerNames).toBeUndefined();
		expect(anonymous.passengerType).toBeUndefined();
	});

	it('will not be a transit pass without a time, which the leg requires', () => {
		// departureDateTime is required unless the object has a validity
		// interval, so a journey with neither has to be generic
		const timeless: TripSummary = {
			shape: 'journey',
			issuer: 'Test Railways',
			from: 'Alpha',
			to: 'Beta',
			details: []
		};
		expect(googlePassKind(timeless, ORIGIN)).toBe('generic');
		expect(googlePassKind({ ...timeless, validFrom: '2026-09-01' }, ORIGIN)).toBe('transit');
	});

	it('declares one class for every operator, past draft so an object can exist', () => {
		const payload = buildPassPayload(seated, ascii('TICKET'), AZTEC, '333', ORIGIN);
		if (!('transitClasses' in payload)) throw new Error('expected a transit pass');
		const [cls] = payload.transitClasses;
		expect(cls.id).toBe('333.ticketish_rail_v4');
		// one class for every operator means this cannot name one, so it names
		// the app; the operator is on the leg, in the colour and in the rows
		expect(cls.issuerName).toBe('ticketish');
		// a draft class cannot have objects created against it
		expect(cls.reviewStatus).toBe('UNDER_REVIEW');
		expect(cls.transitType).toBe('RAIL');
		expect(cls.logo).toEqual({ sourceUri: { uri: `${ORIGIN}/icons/icon-192.png` } });
		const [obj] = payload.transitObjects;
		expect(obj.classId).toBe(cls.id);
	});

	it('falls back to a generic pass with no origin to host a logo', () => {
		const payload = buildPassPayload(seated, ascii('TICKET'), AZTEC, '333', undefined);
		expect('genericObjects' in payload).toBe(true);
		expect('transitObjects' in payload).toBe(false);
	});
});

describe('the validity interval', () => {
	it('runs to the end of the last day where the ticket gives a bare date', () => {
		const dated = { ...periodTrip, validFrom: '2026-09-01', validUntil: '2026-09-30' };
		expect(buildGenericObject(dated, ascii('X'), AZTEC, '333').validTimeInterval).toEqual({
			start: { date: '2026-09-01T00:00:00Z' },
			end: { date: '2026-09-30T23:59:59Z' }
		});
	});
});

describe('the pass itself', () => {
	it('puts the ticket text into the barcode unchanged', () => {
		const payload = ascii('TICKETTEXT-0001');
		const object = buildGenericObject(trip, payload, AZTEC, '333') as {
			barcode: { type: string; value: string };
			id: string;
			classId: string;
		};
		expect(object.barcode.type).toBe('AZTEC');
		expect(object.barcode.value).toBe('TICKETTEXT-0001');
		expect(object.id.startsWith('333.')).toBe(true);
		expect(object.classId).toBe('333.ticketish_generic');
	});

	it('writes a binary payload one character per byte', () => {
		// every byte value, including the ones a text encoding would mangle
		const payload = Uint8Array.from({ length: 256 }, (_, i) => i);
		const object = buildGenericObject(trip, payload, AZTEC, '333') as {
			barcode: { value: string };
		};
		const value = object.barcode.value;
		expect(value.length).toBe(256);
		// what Google has to do to give the symbol back its bytes
		expect([...value].map((c) => c.charCodeAt(0))).toEqual([...payload]);
	});

	it('says this app at the top and the operator under it', () => {
		const object = buildGenericObject(trip, ascii('X'), AZTEC, '333') as {
			cardTitle: { defaultValue: { value: string } };
			subheader: { defaultValue: { value: string } };
			textModulesData: { id: string; body: string }[];
		};
		expect(object.cardTitle.defaultValue.value).toBe('ticketish');
		expect(object.subheader.defaultValue.value).toBe('Test Railways');
		const note = object.textModulesData.find((r) => r.id === 'unofficial')!;
		expect(note.body).toMatch(/Not issued by the operator/);
	});

	it('keeps the note its own slot rather than losing it to the row cap', () => {
		const wordy: TripSummary = {
			...trip,
			passenger: 'A Traveller',
			coach: '7',
			seat: '41',
			validFrom: '2026-09-01T08:00',
			validUntil: '2026-09-01T23:59',
			reference: 'ABC123',
			price: '99.00 EUR',
			details: Array.from({ length: 6 }, (_, i) => ({ label: `Extra ${i}`, value: `${i}` }))
		};
		const rows = (
			buildGenericObject(wordy, ascii('X'), AZTEC, '333') as { textModulesData: { id: string }[] }
		).textModulesData;
		// ten is all Google shows, and the last of them is the note
		expect(rows).toHaveLength(10);
		expect(rows[rows.length - 1].id).toBe('unofficial');
	});

	it('carries the mapped fields as text rows', () => {
		const object = buildGenericObject(trip, ascii('X'), AZTEC, '333') as {
			textModulesData: { header: string; body: string }[];
		};
		const rows = Object.fromEntries(object.textModulesData.map((r) => [r.header, r.body]));
		expect(rows.Train).toBe('1234');
		expect(rows.Departs).toBe('2026-09-01 08:15');
		expect(rows.Fare).toBe('Advance');
	});

	it('signs a save link the service account key verifies', async () => {
		const { json, publicKeyPem } = serviceAccount();
		const issuer = await loadGoogleIssuer(json, '333');
		const { jwt, url } = await buildSaveLink(trip, ascii('TICKETTEXT-0001'), AZTEC, issuer);

		expect(url).toBe(`https://pay.google.com/gp/v/save/${jwt}`);
		const [header, claims, signature] = jwt.split('.');
		expect(JSON.parse(Buffer.from(header, 'base64url').toString())).toEqual({
			alg: 'RS256',
			typ: 'JWT'
		});
		const payload = JSON.parse(Buffer.from(claims, 'base64url').toString());
		expect(payload.typ).toBe('savetowallet');
		expect(payload.iss).toBe('passes@example.iam.gserviceaccount.com');
		// the class is declared alongside the object, so a fresh issuer works
		expect(payload.payload.genericClasses[0].id).toBe('333.ticketish_generic');

		const verifier = createVerify('sha256');
		verifier.update(`${header}.${claims}`);
		expect(verifier.verify(publicKeyPem, Buffer.from(signature, 'base64url'))).toBe(true);
	});

	it('warns past the documented safe length instead of refusing', async () => {
		const { json } = serviceAccount();
		const issuer = await loadGoogleIssuer(json, '333');
		const wordy = { ...trip, details: [{ label: 'Note', value: 'x'.repeat(SAFE_JWT_LENGTH) }] };
		const link = await buildSaveLink(wordy, ascii('TICKET'), AZTEC, issuer);
		expect(link.jwt.length).toBeGreaterThan(SAFE_JWT_LENGTH);
		expect(link.warnings.join(' ')).toMatch(/Google calls safe/);
		expect(link.url).toContain(link.jwt);
	});

	it('refuses only what no link would carry at all', async () => {
		const { json } = serviceAccount();
		const issuer = await loadGoogleIssuer(json, '333');
		const huge = { ...trip, details: [{ label: 'Note', value: 'x'.repeat(MAX_JWT_LENGTH) }] };
		await expect(buildSaveLink(huge, ascii('TICKET'), AZTEC, issuer)).rejects.toThrow(
			/past anything a link will carry/
		);
	});

	it('signs a real-sized binary ticket, over the safe length and under the cap', async () => {
		const { json } = serviceAccount();
		const issuer = await loadGoogleIssuer(json, '333');
		// a UIC payload is a few hundred bytes of compressed data and signature
		const payload = Uint8Array.from({ length: 414 }, (_, i) => (i * 37 + 11) % 256);
		const link = await buildSaveLink(trip, payload, AZTEC, issuer);
		expect(link.jwt.length).toBeGreaterThan(SAFE_JWT_LENGTH);
		expect(link.jwt.length).toBeLessThan(MAX_JWT_LENGTH);
		// both caveats: the encoding, and the length
		expect(link.warnings.length).toBe(3);
	});
});
