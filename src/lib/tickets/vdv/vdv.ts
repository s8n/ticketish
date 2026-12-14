// SPDX-FileCopyrightText: 2026 ave
// SPDX-License-Identifier: EUPL-1.2
// Ported from zuegli (EUPL-1.2), so it cannot also be offered under MIT.

/**
 * VDV-KA barcode tickets (German Verbund / Deutschlandticket).
 *
 * The barcode is a BER-TLV envelope holding an ISO 9796-2 signature with
 * message recovery (tag 9E) plus the residual data (9A), the issuer's CV
 * certificate (7F21) and the CA reference (42). Recovering the CV
 * certificate with the CA's public key yields the issuer key, which in turn
 * recovers the ticket itself. Some issuers wrap all of that in a MOTICS
 * copy-protection container.
 *
 * Structures ported from zuegli's main/vdv (EUPL-1.2). CA public keys are
 * built from VDV's public LDAP directory by scripts/build-vdv-keys.py.
 */
import caKeys from './ca-keys.json' with { type: 'json' };
import { parseFirstTlv, parseTlv, tlvMap } from './tlv.ts';
import { sha1 } from './sha1.ts';
import { vdvDateTime } from './datetime.ts';
import { parseSpatialValidity, type VdvSpatialValidity } from './spatial.ts';
import { bigIntToBytes, bytesToBigInt, modPow } from '../bigint.ts';
import { ascii, beUint, hex, isLatin1Text } from '../bytes.ts';
import { pad } from '../dates.ts';

export interface CaKey {
	name: string;
	profile: number;
	modulus_hex: string;
	exponent_hex: string;
}

/** Key store, overridable so tests can sign with their own throwaway key. */
export type VdvCaKeyStore = Record<string, CaKey>;

const CA_KEYS = caKeys as unknown as VdvCaKeyStore;

const TAG_SIGNATURE = 0x9e;
const TAG_REMAINDER = 0x9a;
const TAG_CERTIFICATE = 0x7f21;
const TAG_CA_REFERENCE = 0x42;
const TAG_MULTIPLE_AUTHORIZATIONS = 0xef;
const TAG_NUMBER_AUTHORIZATIONS = 0x90;
const TAG_CERT_CONTENT = 0x5f4e;
const TAG_CERT_SIGNATURE = 0x5f37;
const TAG_CERT_REMAINDER = 0x5f38;
const TAG_COPY_PROTECTION = 0x7f70;
const TAG_MOTICS_APP_DATA = 0x5f77;
// Giesecke+Devrient style container: flat 5F01..5F09 with the VDV envelope in 7F07
const TAG_GD_APP_DATA = 0x7f07;
const TAG_GD_IDENTIFIER = 0x5f01;

const MODULUS_LEN: Record<number, number> = { 3: 192, 4: 128, 5: 128, 6: 128, 7: 248 };

export interface VdvProductDataElement {
	tag: number;
	name: string;
	/** Set for the basic data element. */
	basic?: VdvBasicData;
	/** Set for the passenger element, which gets its own presentation. */
	passenger?: VdvPassenger;
	line?: VdvLine;
	lineTrip?: VdvLineTrip;
	/** The original (0xDC) or alternative (0xD9) spatial validity. */
	spatial?: VdvSpatialValidity;
	/** The info text. */
	text?: string;
	rmvProduct?: RmvProductData;
	rmvPrivate?: RmvPrivateData;
	medium?: VdvIdentificationMedium;
	hex: string;
}

export interface VdvTicket {
	version: string;
	ticketId: number;
	ticketOrgId: number;
	productNumber: number;
	productOrgId: number;
	validityStart: string;
	validityEnd: string;
	kvpOrgId: number;
	terminalType: number;
	terminalNumber: number;
	terminalOwnerId: number;
	transactionTime: string | null;
	locationType: number;
	locationNumber: number;
	locationOrgId: number;
	samId: number;
	samVersion: number;
	/** The SAM's sequence numbers, before and after the version byte. */
	samSequenceNumber1: number;
	samSequenceNumber2: number;
	productData: VdvProductDataElement[];
	/** Product-specific transaction data (0x8A), hex, empty when the element is. */
	productTransactionHex: string;
}

export interface VdvBarcode {
	container: 'plain' | 'motics';
	containerIdentifier?: string;
	caReference: string | null;
	certificateHolder: string | null;
	recovered: boolean;
	error?: string;
	tickets: VdvTicket[];
	payloadHex?: string;
}

/** ISO 9796-2 scheme 2 message recovery: returns the full message or null. */
function recover(
	signature: Uint8Array,
	remainder: Uint8Array,
	modulusHex: string,
	exponentHex: string
): Uint8Array | null {
	const modulus = BigInt('0x' + modulusHex);
	const modulusLen = modulusHex.length / 2;
	const m = modPow(bytesToBigInt(signature), BigInt('0x' + exponentHex), modulus);
	const data = bigIntToBytes(m, modulusLen);
	if (data[0] !== 0x6a || data[data.length - 1] !== 0xbc) return null;
	const body = data.subarray(1, data.length - 21);
	const digest = data.subarray(data.length - 21, data.length - 1);
	const message = new Uint8Array(body.length + remainder.length);
	message.set(body);
	message.set(remainder, body.length);
	const actual = sha1(message);
	if (!digest.every((b, i) => b === actual[i])) return null;
	return message;
}

function caReferenceString(data: Uint8Array): string {
	return [
		ascii(data.subarray(0, 2)),
		ascii(data.subarray(2, 5)),
		(data[5] & 0xf0) >> 4,
		data[5] & 0x0f,
		data[6],
		2000 + unBcd(data[7])
	].join('/');
}

interface CertKey {
	name: string;
	modulusHex: string;
	exponentHex: string;
}

/** Pull the issuer public key out of a CV certificate's recovered content. */
function certificateKey(content: Uint8Array): CertKey {
	const profile = content[0];
	const modulusLen = MODULUS_LEN[profile];
	if (!modulusLen) throw new Error(`unknown certificate profile ${profile}`);
	// The signature algorithm OID sits at offset 32 with a variable length;
	// walk to its end, then the modulus and exponent follow.
	let offset = 32;
	for (;;) {
		if (offset >= content.length) throw new Error('malformed certificate content');
		const b = content[offset++];
		if (b & 0x80) continue;
		const remaining = content.length - offset;
		if (remaining - modulusLen >= 1 && remaining - modulusLen <= 4) break;
	}
	return {
		name: ascii(content.subarray(21, 27)),
		modulusHex: hex(content.subarray(offset, offset + modulusLen)),
		exponentHex: hex(content.subarray(offset + modulusLen)) || '03'
	};
}

function versionNumber(d: Uint8Array): string {
	const major = d[0] >> 4;
	let minor = d[0] & 0x0f;
	let revision: number;
	if (minor === 1) {
		minor = 10 + (d[1] >> 4);
		revision = d[1] & 0x0f;
	} else {
		revision = (d[1] >> 4) * 10 + (d[1] & 0x0f);
	}
	return `${major}.${minor}.${revision}`;
}

const int = beUint;

// Tag names from the VDV-KA spec table as reproduced in KCD eTicketinfo,
// whose German names are given beside each.
const PRODUCT_ELEMENT_NAMES: Record<number, string> = {
	0xc7: 'Info text', // Infotext
	0xd6: 'Secure element ID', // ID_MG
	0xd7: 'Identification medium', // Identifikationsmedium
	0xd8: 'Line trip', // Linienfahrtnummer
	0xd9: 'Alternative spatial validity', // Liste_alternativer_Geltungsbereich
	0xda: 'Basic data', // Grundlegende_Daten
	0xdb: 'Passenger data', // Fahrgast
	0xdc: 'Spatial validity', // Liste_originaerer_Geltungsbereich
	0xdd: 'Line', // Linie
	0xde: 'Product owner data' // PV_Container
};

/** A line the product is bound to (0xDD, Linie). */
export interface VdvLine {
	/** Organisation_ID_PV */
	pvOrgId: number;
	/** Organisation_ID_DL, the operator */
	dlOrgId: number;
	lineNumber: number;
	/** Zielhaltestelle */
	destinationStop: number;
}

/** A single trip on a line (0xD8, Linienfahrtnummer). */
export interface VdvLineTrip {
	/** Organisation_ID_DL, the operator */
	dlOrgId: number;
	lineNumber: number;
	tripNumber: number;
}

// KCD names the fields of both elements and gives their total lengths, nine
// and seven bytes, but not each field's width. The widths here are the only
// split that matches those lengths with two byte organisation IDs like
// everywhere else in VDV-KA and a three byte stop like the location number,
// so they are inferred; anything of another length stays raw.
function parseLine(d: Uint8Array): VdvLine | undefined {
	if (d.length !== 9) return undefined;
	return {
		pvOrgId: int(d, 0, 2),
		dlOrgId: int(d, 2, 4),
		lineNumber: int(d, 4, 6),
		destinationStop: int(d, 6, 9)
	};
}

function parseLineTrip(d: Uint8Array): VdvLineTrip | undefined {
	if (d.length !== 7) return undefined;
	return { dlOrgId: int(d, 0, 2), lineNumber: int(d, 2, 4), tripNumber: int(d, 4, 7) };
}

const GENDERS: Record<number, string> = { 1: 'male', 2: 'female', 3: 'diverse' };

export interface VdvPassenger {
	gender: string | null;
	dateOfBirth: string | null;
	forename: string;
	surname: string;
	/**
	 * True when the name is stored abbreviated. The format deliberately keeps
	 * only the first and last letter of each part plus a count of the hidden
	 * ones, so the barcode does not carry the full name.
	 */
	abbreviated: boolean;
}

const unBcd = (byte: number) => (byte >> 4) * 10 + (byte & 0x0f);

/** Expand "E3a" into "E___a": first letter, hidden count, last letter. */
function expandAbbreviated(part: string): string {
	const pattern = /(\p{L}?)(\d+)(\p{L}?)/gu;
	const pieces: string[] = [];
	let match: RegExpExecArray | null;
	while ((match = pattern.exec(part)) !== null) {
		const [, start, count, end] = match;
		// zero means "any number of letters"
		const hidden = Number(count) === 0 ? '…' : '_'.repeat(Number(count));
		pieces.push(`${start}${hidden}${end}`);
	}
	return pieces.length ? pieces.join(' ') : part;
}

function parsePassengerData(d: Uint8Array): VdvPassenger | null {
	if (d.length < 5) return null;
	// A year like 2000 is BCD "20 00", so a zero byte is legitimate; only an
	// entirely empty field means the date is absent.
	const dob = d.subarray(1, 5);
	const year = unBcd(dob[0]) * 100 + unBcd(dob[1]);
	const month = unBcd(dob[2]);
	const day = unBcd(dob[3]);
	const dateOfBirth =
		dob.some((b) => b !== 0) && month >= 1 && month <= 12 && day >= 1 && day <= 31
			? `${year}-${pad(month)}-${pad(day)}`
			: null;

	const text = new TextDecoder('iso-8859-15').decode(d.subarray(5)).replace(/\0+$/, '');
	let forename = '';
	let surname = text;
	let abbreviated = false;

	if (text.includes('#')) {
		// plain, simply truncated
		[forename, surname] = text.split('#', 2);
	} else if (text.includes('@')) {
		abbreviated = true;
		const [rawForename, rawSurname] = text.split('@', 2);
		forename = expandAbbreviated(rawForename.replace(/\*$/, ''));
		surname = expandAbbreviated(rawSurname.replace(/^\*/, ''));
	}

	return {
		gender: GENDERS[d[0]] ?? null,
		dateOfBirth,
		forename: forename.trim(),
		surname: surname.trim(),
		abbreviated
	};
}

// BezahlArt_CODE, from the VDV-KA spec table 6-43 as reproduced in KCD
// eTicketinfo, plus PayPal from zuegli. The table leaves 2 and 4 unassigned
// and reserves 19 to 23 for CEN.
const PAYMENT_TYPES: Record<number, string> = {
	1: 'Bar',
	3: 'Kreditkarte',
	5: 'POB/PEB',
	6: 'EC-Karte / Lastschrift',
	7: 'Rechnung',
	8: 'Werteinheiten',
	14: 'Gutschein',
	17: 'ec cash',
	24: 'GeldKarte',
	25: 'Mastercard',
	26: 'Visa',
	27: 'HandyTicket Konto',
	28: 'Mobilfunkrechnung',
	111: 'PayPal'
};

// ServiceKlasse_CODE, VDV-KA table 6-60 as reproduced in KCD eTicketinfo: 0 is
// unbestimmt, which the view leaves out.
const SERVICE_CLASSES: Record<number, string> = { 1: '1. Klasse', 2: '2. Klasse' };

// KundenTyp_CODE, VDV-KA table 6-49 as reproduced in KCD eTicketinfo; zuegli
// has the same list. 0 is unspecified.
const PASSENGER_TYPES: Record<number, string> = {
	1: 'Erwachsener',
	2: 'Kind',
	3: 'Student',
	5: 'Behinderter',
	6: 'Sehbehinderter',
	7: 'Hörgeschädigter',
	8: 'Arbeitsloser/Sozialhilfeempfänger',
	9: 'Personal',
	10: 'Militärangehöriger',
	17: 'Kostenpflichtiges Tier',
	19: 'Schüler',
	20: 'Azubi',
	25: 'Senior',
	64: 'Ermäßigt',
	65: 'Fahrrad',
	66: 'Hund'
};

// TransportmittelKategorie_CODE, VDV-KA table 6-71 as reproduced in KCD
// eTicketinfo. Its copy of the table runs some cells together (1, 10, 21 and
// 32 carry part of a neighbouring row), so those codes are left as numbers
// rather than labelled from a guess.
const TRANSPORT_CATEGORIES: Record<number, string> = {
	3: 'S-Bahn',
	4: 'Straßenbahn/Tram',
	6: 'Schiff',
	11: 'Regionalbus',
	19: 'Regionalzug',
	20: 'IC',
	29: 'Regionalexpress',
	30: 'Expressbus',
	31: 'Flughafenzubringer',
	33: 'Verbundnahverkehr ohne Kurzstrecke',
	34: 'SPNV',
	35: 'Verbundnahverkehr ohne Sonderverkehrsmittel',
	36: 'Fähre',
	37: 'Bergbahn'
};

// TerminalTyp_CODE, VDV-KA table 6-70 as reproduced in KCD eTicketinfo, with
// zuegli's reading of 13. That copy runs 5, 8 and 9 into their neighbours,
// so those stay numbers.
const TERMINAL_TYPES: Record<number, string> = {
	0: 'Unbestimmt',
	1: 'Erfassungsterminal für CICO/BIBO',
	2: 'Verkaufsautomat (z. B. Berechtigungen)',
	3: 'Kontrollterminal (mobil, personalbedient)',
	4: 'Kartenausgabeterminal',
	6: 'Entwerter',
	7: 'Multifunktionsterminal (kundenbedient)',
	13: 'Terminal beim Massenpersonalisierer',
	14: 'Servicestelle (personalbedient)',
	15: 'Fahrerterminal (Verkauf und Kontrolle)',
	16: 'HandyTicketserver',
	17: 'eOnline Ticketserver',
	18: 'Verkaufsautomat mobil (kundenbedient)',
	19: 'Kontrollterminal mobil (personalbedient)'
};

// OrtsTyp_CODE, VDV-KA table 6-55 as reproduced in KCD eTicketinfo, plus 212
// from zuegli.
const LOCATION_TYPES: Record<number, string> = {
	0: 'Bushaltestelle',
	1: 'U-Bahn-Station',
	2: 'Bahnhof (Eisenbahn)',
	3: 'Straßenbahnhaltestelle',
	11: 'Verkaufsstelle',
	16: 'Gebiet (auch für Zone)',
	17: 'Korridor',
	200: 'Haltestelle (unabhängig vom Verkehrsmittel)',
	201: 'Massenpersonalisierer',
	202: 'areaList_ID',
	203: 'im Fahrzeug/Zug',
	204: 'TouchPoint',
	205: 'im Fahrzeug der Linie',
	206: 'im Fahrzeug der Zugnummer',
	207: 'Teilzone',
	208: 'neutrale Zone',
	212: 'HAFAS-ID',
	213: 'im Fahrzeug an Haltestelle',
	214: 'Ereignisort',
	215: 'Ticketserver',
	251: 'Ortsteil',
	252: 'Gemeinde (Gemeindekennziffer)',
	253: 'Kreis',
	254: 'Land',
	255: 'keine Angabe'
};

/** The location type that says no location is given. */
export const VDV_NO_LOCATION = 255;

export const vdvPassengerTypeName = (code: number): string | undefined => PASSENGER_TYPES[code];
export const vdvTransportCategoryName = (code: number): string | undefined =>
	TRANSPORT_CATEGORIES[code];
export const vdvTerminalTypeName = (code: number): string | undefined => TERMINAL_TYPES[code];
export const vdvLocationTypeName = (code: number): string | undefined => LOCATION_TYPES[code];

/** Grundlegende_Daten (0xDA). Codes stay numbers; the name functions below label them. */
export interface VdvBasicData {
	paymentType: number;
	passengerType: number;
	/** Efs_Mitnahme 1 and 2: further travellers on the ticket, by type. Empty pairs are left out. */
	coTravellers: VdvCoTravellers[];
	transportCategory: number;
	serviceClass: number;
	/** Price in euro cents, null when the field is empty. */
	price: number | null;
	/** VAT rate in percent. */
	vatRate: number;
	priceLevel: number;
	internalProductNumber: number;
}

export interface VdvCoTravellers {
	passengerType: number;
	count: number;
}

export const vdvPaymentTypeName = (code: number): string | undefined => PAYMENT_TYPES[code];
export const vdvServiceClassName = (code: number): string | undefined => SERVICE_CLASSES[code];

function parseBasicData(d: Uint8Array): VdvBasicData {
	const vat = int(d, 11, 13);
	const price = int(d, 8, 11);
	return {
		paymentType: d[0],
		passengerType: d[1],
		coTravellers: [
			{ passengerType: d[2], count: d[3] },
			{ passengerType: d[4], count: d[5] }
		].filter((c) => c.passengerType || c.count),
		transportCategory: d[6],
		serviceClass: d[7],
		price: price || null,
		// written either as whole percent or in hundredths of one
		vatRate: vat >= 100 ? vat / 100 : vat,
		priceLevel: d[13],
		internalProductNumber: int(d, 14, 17)
	};
}

/** ISO 8859-15 text, the character set VDV-KA strings are in, or null when it does not print. */
function latin1Text(data: Uint8Array): string | null {
	return data.length > 0 && isLatin1Text(data) ? new TextDecoder('iso-8859-15').decode(data) : null;
}

/**
 * Identifikationsmedium (0xD7): one character saying what kind of document
 * or account the ticket is tied to, then its number as text. What follows
 * the type is shown as written: tickets tied to a phone carry a token there
 * as often as a phone number.
 */
export interface VdvIdentificationMedium {
	type: string;
	number: string;
}

// IdentifikationsmediumTyp_CODE, VDV-KA table 6-46 as reproduced in KCD
// eTicketinfo, which gives the first seven; the rest are zuegli's.
const IDENTIFICATION_TYPES: Record<string, string> = {
	E: 'Girocard (ec-Karte)',
	K: 'Kreditkarte',
	Ö: 'ÖPNV-Kundenkarte',
	P: 'Personalausweis',
	T: 'Telefonnummer',
	Z: 'Sozialpass',
	S: 'Schüler-/Studentenausweis',
	R: 'Reisepass',
	A: 'Studentenausweis',
	C: 'Client-ID',
	G: 'Geräte-ID (IMEI)',
	X: 'Nur gültig auf Sicherheitspapier',
	Y: 'Nur gültig auf Sicherheitspapier (entwertbar)'
};

export const vdvIdentificationTypeName = (type: string): string | undefined =>
	IDENTIFICATION_TYPES[type];

function parseIdentificationMedium(d: Uint8Array): VdvIdentificationMedium | undefined {
	// KCD keys Ö by its UTF-8 bytes, so an issuer may write it that way
	// rather than as the single ISO 8859-15 byte
	const utf8Umlaut = d[0] === 0xc3 && d[1] === 0x96;
	const text = latin1Text(utf8Umlaut ? d.subarray(2) : d.subarray(1));
	if (text === null && d.length > (utf8Umlaut ? 2 : 1)) return undefined;
	const type = utf8Umlaut ? 'Ö' : latin1Text(d.subarray(0, 1));
	if (!type) return undefined;
	return { type, number: (text ?? '').trim() };
}

/** RMV's organisation ID, whose tickets carry the two layouts below. */
const RMV_ORG_ID = 36;

/**
 * RMV writes its product data as a fixed 0x44 byte record instead of TLV
 * elements. Layout from zuegli's RMVProductData.
 */
export interface RmvProductData {
	startTariffPoint: number;
	endTariffPoint: number;
	priceLevel: number;
	/** Price in euro cents. */
	price: number;
	/** VAT rate in percent. */
	vatRate: number;
	passenger: VdvPassenger | null;
}

const RMV_PRODUCT_DATA_LENGTH = 0x44;

function parseRmvProductData(d: Uint8Array): RmvProductData {
	const vat = int(d, 27, 29);
	// gender, birth date and name in the order the passenger element has them
	const passenger = new Uint8Array(30);
	passenger[0] = d[59];
	passenger.set(d.subarray(60, 64), 1);
	passenger.set(d.subarray(34, 59), 5);
	return {
		startTariffPoint: int(d, 1, 4),
		endTariffPoint: int(d, 7, 10),
		priceLevel: d[23],
		price: int(d, 24, 27),
		vatRate: vat >= 100 ? vat / 100 : vat,
		passenger: parsePassengerData(passenger)
	};
}

/** RMV's PV container (0xDE). Layout from zuegli's RMVPrivateData. */
export interface RmvPrivateData {
	orgId: number;
	/** The operator's short name. */
	operator: string;
	/** The rest of the container, hex. */
	restHex: string;
}

function parseRmvPrivateData(d: Uint8Array): RmvPrivateData | undefined {
	if (d.length < 9) return undefined;
	return {
		orgId: int(d, 0, 2),
		operator: new TextDecoder('iso-8859-15').decode(d.subarray(2, 9)).trim(),
		restHex: hex(d.subarray(9))
	};
}

function parseProductData(data: Uint8Array, productOrgId: number): VdvProductDataElement[] {
	let items;
	try {
		items = parseTlv(data);
	} catch {
		if (data.length === RMV_PRODUCT_DATA_LENGTH) {
			return [
				{ tag: 0, name: 'RMV product data', rmvProduct: parseRmvProductData(data), hex: hex(data) }
			];
		}
		return [{ tag: 0, name: 'Unparsed', hex: hex(data) }];
	}
	return items
		.filter((i) => i.value.some((b) => b !== 0))
		.map((i) => ({
			tag: i.tag,
			name: PRODUCT_ELEMENT_NAMES[i.tag] ?? `Element 0x${i.tag.toString(16)}`,
			basic: i.tag === 0xda && i.value.length >= 17 ? parseBasicData(i.value) : undefined,
			passenger: i.tag === 0xdb ? (parsePassengerData(i.value) ?? undefined) : undefined,
			spatial:
				i.tag === 0xdc || i.tag === 0xd9 ? (parseSpatialValidity(i.value) ?? undefined) : undefined,
			line: i.tag === 0xdd ? parseLine(i.value) : undefined,
			lineTrip: i.tag === 0xd8 ? parseLineTrip(i.value) : undefined,
			text: i.tag === 0xc7 ? (latin1Text(i.value) ?? undefined) : undefined,
			medium: i.tag === 0xd7 ? parseIdentificationMedium(i.value) : undefined,
			rmvPrivate:
				i.tag === 0xde && productOrgId === RMV_ORG_ID ? parseRmvPrivateData(i.value) : undefined,
			hex: hex(i.value)
		}));
}

function parseTicket(data: Uint8Array): VdvTicket {
	if (data.length < 111) throw new Error(`VDV ticket too short (${data.length} bytes)`);
	const trailer = data.subarray(data.length - 5);
	if (ascii(trailer.subarray(0, 3)) !== 'VDV') {
		throw new Error('missing VDV trailer');
	}

	const header = data.subarray(0, 18);
	let rest = data.subarray(18);

	const product = parseFirstTlv(rest);
	if (product.item.tag !== 0x85) throw new Error('missing VDV product data');
	rest = rest.subarray(product.end);

	const commonTransaction = rest.subarray(0, 17);
	rest = rest.subarray(17);

	const productTransaction = parseFirstTlv(rest);
	if (productTransaction.item.tag !== 0x8a) {
		throw new Error('missing VDV product transaction data');
	}
	rest = rest.subarray(productTransaction.end);

	const issueData = rest.subarray(0, 12);

	return {
		version: versionNumber(trailer.subarray(3, 5)),
		ticketId: int(header, 0, 4),
		ticketOrgId: int(header, 4, 6),
		productNumber: int(header, 6, 8),
		productOrgId: int(header, 8, 10),
		validityStart: vdvDateTime(header.subarray(10, 14)) ?? '',
		validityEnd: vdvDateTime(header.subarray(14, 18)) ?? '',
		kvpOrgId: int(commonTransaction, 0, 2),
		terminalType: commonTransaction[2],
		terminalNumber: int(commonTransaction, 3, 5),
		terminalOwnerId: int(commonTransaction, 5, 7),
		transactionTime: vdvDateTime(commonTransaction.subarray(7, 11)),
		locationType: commonTransaction[11],
		locationNumber: int(commonTransaction, 12, 15),
		locationOrgId: int(commonTransaction, 15, 17),
		samSequenceNumber1: int(issueData, 0, 4),
		samVersion: issueData[4],
		samSequenceNumber2: int(issueData, 5, 9),
		samId: int(issueData, 9, 12),
		productData: parseProductData(product.item.value, int(header, 8, 10)),
		productTransactionHex: hex(productTransaction.item.value)
	};
}

interface Authorization {
	signature: Uint8Array;
	remainder: Uint8Array;
}

function readAuthorizations(tags: Map<number, Uint8Array>): Authorization[] {
	const multi = tags.get(TAG_MULTIPLE_AUTHORIZATIONS);
	if (multi) {
		const items = parseTlv(multi);
		if (!items.length || items[0].tag !== TAG_NUMBER_AUTHORIZATIONS) {
			throw new Error('missing VDV authorization count');
		}
		const count = items[0].value[0];
		const out: Authorization[] = [];
		for (let i = 0; i < count * 2; i += 2) {
			const sig = items[i + 1];
			const rem = items[i + 2];
			if (!sig || sig.tag !== TAG_SIGNATURE || !rem || rem.tag !== TAG_REMAINDER) {
				throw new Error('malformed VDV authorization list');
			}
			out.push({ signature: sig.value, remainder: rem.value });
		}
		return out;
	}
	const sig = tags.get(TAG_SIGNATURE);
	const rem = tags.get(TAG_REMAINDER);
	if (!sig || !rem) throw new Error('missing VDV signature');
	return [{ signature: sig, remainder: rem }];
}

export function isVdv(data: Uint8Array): boolean {
	try {
		const items = parseTlv(data);
		if (!items.length) return false;
		const tags = new Set(items.map((i) => i.tag));
		if (tags.has(TAG_SIGNATURE) && tags.has(TAG_CERTIFICATE)) return true;
		if (tags.has(TAG_MULTIPLE_AUTHORIZATIONS) && tags.has(TAG_CERTIFICATE)) return true;
		if (tags.has(TAG_COPY_PROTECTION)) return true;
		if (tags.has(TAG_GD_IDENTIFIER) && tags.has(TAG_GD_APP_DATA)) return true;
		return false;
	} catch {
		return false;
	}
}

export function parseVdv(data: Uint8Array, caKeys_: VdvCaKeyStore = CA_KEYS): VdvBarcode {
	let tags = tlvMap(data);
	let container: 'plain' | 'motics' = 'plain';
	let containerIdentifier: string | undefined;

	// MOTICS copy-protection containers hold the VDV envelope inside
	const copyProtection = tags.get(TAG_COPY_PROTECTION);
	if (copyProtection) {
		container = 'motics';
		const inner = tlvMap(copyProtection);
		const app = inner.get(TAG_MOTICS_APP_DATA);
		if (!app) throw new Error('MOTICS container without application data');
		tags = tlvMap(app);
	} else if (tags.has(TAG_GD_APP_DATA) && tags.has(TAG_GD_IDENTIFIER)) {
		container = 'motics';
		containerIdentifier = new TextDecoder().decode(tags.get(TAG_GD_IDENTIFIER)!);
		tags = tlvMap(tags.get(TAG_GD_APP_DATA)!);
	}

	const carBytes = tags.get(TAG_CA_REFERENCE);
	const caReference = carBytes && carBytes.length === 8 ? caReferenceString(carBytes) : null;
	const base: VdvBarcode = {
		container,
		containerIdentifier,
		caReference,
		certificateHolder: null,
		recovered: false,
		tickets: []
	};

	const certRaw = tags.get(TAG_CERTIFICATE);
	if (!certRaw) return { ...base, error: 'no CV certificate in barcode' };

	const certTags = tlvMap(certRaw);
	let content = certTags.get(TAG_CERT_CONTENT);
	if (!content) {
		const certSig = certTags.get(TAG_CERT_SIGNATURE);
		const certRem = certTags.get(TAG_CERT_REMAINDER);
		if (!certSig || !certRem) return { ...base, error: 'incomplete CV certificate' };
		const caKey = caReference ? caKeys_[caReference] : undefined;
		if (!caKey) {
			return { ...base, error: `no published CA key for ${caReference ?? 'unknown CA'}` };
		}
		const recoveredContent = recover(certSig, certRem, caKey.modulus_hex, caKey.exponent_hex);
		if (!recoveredContent) return { ...base, error: 'CV certificate recovery failed' };
		content = recoveredContent;
	}

	let issuerKey: CertKey;
	try {
		issuerKey = certificateKey(content);
	} catch (e) {
		return { ...base, error: e instanceof Error ? e.message : String(e) };
	}
	base.certificateHolder = issuerKey.name;

	let authorizations: Authorization[];
	try {
		authorizations = readAuthorizations(tags);
	} catch (e) {
		return { ...base, error: e instanceof Error ? e.message : String(e) };
	}

	const tickets: VdvTicket[] = [];
	let payloadHex: string | undefined;
	for (const auth of authorizations) {
		const message = recover(auth.signature, auth.remainder, issuerKey.modulusHex, issuerKey.exponentHex);
		if (!message) return { ...base, error: 'ticket signature recovery failed' };
		payloadHex ??= hex(message);
		try {
			tickets.push(parseTicket(message));
		} catch (e) {
			return {
				...base,
				recovered: true,
				payloadHex,
				error: e instanceof Error ? e.message : String(e)
			};
		}
	}

	return { ...base, recovered: true, tickets, payloadHex };
}
