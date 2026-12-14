// SPDX-FileCopyrightText: 2026 ave
// SPDX-License-Identifier: MIT OR EUPL-1.2

/**
 * BoB tickets, the Swedish national ticket standard.
 *
 * BoB (Biljetter och Betalning) is Samtrafiken's standard for issuing and
 * validating tickets across the Swedish public transport authorities, so this
 * is not one operator's format: Skånetrafiken, Västtrafik, SL and the rest all
 * issue through it, and which of them a ticket came from is a participant id
 * inside it rather than anything about its shape.
 *
 * The barcode is an Aztec symbol holding zlib compressed CBOR:
 *
 *   {"v": h'6131', "p": <bytes>}          the container, v is the CBOR text "1"
 *     p -> [protected, payload, signature]   the device signature, optional
 *       protected: {alg, did, kid, t, app, prx, loc, ua}
 *       payload -> [protected, payload, signature]   the issuer signature
 *         protected: {alg, iid, kid, miv, exp, nbf, dsp, dsi, tpk}
 *         payload:   {"<iid>": [ {c_vn, c_vm, c_vt, c_md, c_tc}, … ]}
 *
 * Both layers are JWS (RFC 7515) adapted to CBOR, which is why each nested
 * structure is carried as a byte string: the signature covers the encoded
 * bytes, so they have to survive decoding unchanged.
 *
 * The device layer is optional (MTS1 2.5 and 2.6). The container holds either
 * the issuer signed bundle itself or the device signed one wrapped around it,
 * and the first layer's header says which: an `iid` makes it the issuer's, a
 * `did` the device's.
 *
 * Where the device layer is there, it is the reason a BoB ticket cannot be
 * treated as a static payload. The issuer signs the ticket once with ES256 and
 * that signature lasts until `exp`, a month or so out. The app then re-signs
 * the whole thing every few seconds with a truncated HMAC (the "HS256-128"
 * the header names), stamping the moment into `t`. An inspector's reader
 * checks that stamp is recent, so a screenshot of the barcode stops validating
 * almost immediately even though the ticket inside it is still perfectly
 * good. Three photographs of one ticket taken seconds apart differ in `t` and
 * in the outer signature, and are byte identical from the issuer signature
 * inwards.
 *
 * Nothing here verifies either signature. The keys live in Samtrafiken's
 * participant registry, which is not public and would be a network round trip
 * besides, and verification is out of scope in this repo anyway.
 *
 * Written from the BoB documentation's description of the electronic ticket
 * and the travel condition syntax, not ported from any implementation.
 */
import { unzlibSync } from 'fflate';
import { decodeCbor, isCborMap, cborBytes, cborText, type CborValue } from './cbor.ts';
import { hex } from '../bytes.ts';

/**
 * The container version, MTS1's major version. "v" is the version as CBOR
 * encoded text, carried as a byte string, so h'6131' is the text "1".
 */
const CONTAINER_VERSION = '1';

/**
 * A BoB barcode is a few hundred bytes. The cap is what keeps a payload that
 * merely starts like zlib from being inflated at length before being rejected.
 */
const MAX_COMPRESSED = 8192;
const MIN_COMPRESSED = 32;

/** The device signature, which is the layer that rotates. */
export interface BobDeviceSignature {
	/** "HS256-128", a SHA-256 HMAC truncated to its first 128 bits. */
	algorithm: string | null;
	/** The device the ticket is installed on, as the issuer numbered it. */
	deviceId: string | null;
	keyId: string | null;
	/** When this signature was made, which is seconds ago on a live screen. */
	signedAt: string | null;
	/** The issuing app, by participant id. */
	appId: string | null;
	/** Proximity data the device picked up from devices nearby. */
	proximity: string | null;
	/** Where the device was, as WGS84 decimal "latitude,longitude". */
	location: string | null;
	/** A user agent id the app provider publishes through BoB's Device API. */
	userAgent: string | null;
	signature: string;
}

/** The issuer's signature over the ticket itself. */
export interface BobIssuerSignature {
	/** "ES256" on everything seen; the registry holds the P-256 public keys. */
	algorithm: string | null;
	/** Participant id of whoever issued the ticket. */
	issuerId: string | null;
	keyId: string | null;
	/** When the issuer signature stops being accepted. */
	expires: string | null;
	/** When it starts being accepted, for a bundle issued ahead of its use. */
	notBefore: string | null;
	/** Participant id of whoever provides the device signature above. */
	deviceSignatureProvider: string | null;
	/** The device id the device signature is expected to carry. */
	deviceSignatureId: string | null;
	/** The MTS1 minor version the ticket complies with; `v` is the major. */
	miv: string | null;
	/**
	 * The token's public key, a JWK, when the ticket also needs a detached
	 * signature from the token holding the private half. Its members are
	 * kept as text: kty, crv, x and y for EC, kty, n and e for RSA.
	 */
	tokenPublicKey: Record<string, string> | null;
	signature: string;
}

/**
 * One `tpc` entry: a traveller category and the travellers in it (MTS3 5).
 */
export interface BobPassengers {
	/**
	 * The traveller category, a code Samtrafiken recommends taking from its
	 * coordinated traveller category table, such as "a". It is shown as the
	 * code.
	 */
	category: string | null;
	/** How many travellers the category covers. */
	count: string | null;
	/** The class of service. */
	travelClass: string | null;
	/** The travellers' identifiers. */
	travellerIds: string[];
	/** The travellers' names. */
	travellerNames: string[];
	/** Seat reservations. */
	seats: string[];
}

/** The fare as rendered for the traveller, MTS3's `far`. */
export interface BobFare {
	amount: string | null;
	/** MTS3 types it as a number and does not say whether rate or amount. */
	vat: string | null;
	/** ISO 4217. */
	currency: string | null;
}

/**
 * What a travel condition says, as far as it is safe to read.
 *
 * The condition is a boolean expression in BoB's compact syntax, with named
 * conditions, participant scoped properties, and parentheses: the
 * documentation's own example reads
 * `42 : @P7M/20160618T0000 & 42:zone:[1,5,7] & (! #peakHours | #holidays)`.
 * Only the parts that stand alone whatever the rest of the expression does are
 * pulled out, which means an interval the whole expression requires and the
 * names that appear. The raw string is always kept, because it is the only
 * complete statement of what the ticket is good for.
 */
export interface BobTravelCondition {
	raw: string;
	/** Start of the validity interval, when one is given as a timestamp. */
	validFrom: string | null;
	/** End of it. An interval may instead give a duration, left in `raw`. */
	validUntil: string | null;
	/** The `#name` conditions, which name a product, zone or restriction. */
	names: string[];
}

/** One ticket's claims, as the issuer signed them. */
export interface BobClaim {
	/** The participant whose namespace these claims are written in. */
	participantId: string;
	/** The ticket's own identifier. */
	ticketId: string | null;
	/** When the ticket was issued, `toi`. */
	issuedAt: string | null;
	/** When its validity starts, `sov`. */
	validFrom: string | null;
	/** When it was activated, `toa`. */
	activatedAt: string | null;
	/**
	 * `rvl`, an ISO 8601 duration the ticket is valid for, counted from
	 * activation or the start of validity.
	 */
	relativeValidity: string | null;
	fare: BobFare | null;
	/** Product identifiers, `pds`, in the issuer's own numbering. */
	productIds: string[];
	/** The traveller's preferred language, an RFC 5646 tag. */
	language: string | null;
	/** An identifier of the traveller, `tri`. */
	travellerId: string | null;
	passengers: BobPassengers[];
	condition: BobTravelCondition | null;
	/**
	 * Which versions the claims were written against, by the c_v* keys that
	 * carry them: c_vn the coordinated name space serial, c_vm the macro
	 * definitions serial, c_vt the TICKLE language version (MTS3 2.2).
	 */
	definitionVersions: Record<string, string>;
	/** Claim keys with no mapping here, so nothing signed is hidden. */
	other: Record<string, unknown>;
}

export interface BobTicket {
	/** The container version, MTS1's major version: "1" so far. */
	containerVersion: string;
	/** The rotating device signature, null when the issuer's is the outer layer. */
	device: BobDeviceSignature | null;
	issuer: BobIssuerSignature;
	claims: BobClaim[];
}

/**
 * BoB writes timestamps in ISO 8601's basic form, `20260815T133346Z`, which
 * nothing else in the app displays. Widening it to the extended form is what
 * the rest of the formatting expects, and a string that is not a timestamp is
 * returned untouched rather than mangled into one.
 */
function expandTimestamp(value: string | null): string | null {
	if (!value) return null;
	const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z|[+-]\d{2}:?\d{2})?$/.exec(value);
	if (!m) return value;
	const [, y, mo, d, h, mi, s, zone] = m;
	// an offset is widened too, "+0200" to "+02:00", so the result parses
	const offset = zone && zone !== 'Z' ? `${zone.slice(0, 3)}:${zone.slice(-2)}` : (zone ?? '');
	return `${y}-${mo}-${d}T${h}:${mi}${s ? `:${s}` : ''}${offset}`;
}

type Layer = [{ [key: string]: CborValue }, Uint8Array, Uint8Array];

/** A JWS layer: the three byte strings a CBOR signature array holds. */
function signatureLayer(value: CborValue): Layer {
	if (!Array.isArray(value) || value.length !== 3) throw new Error('not a BoB signature array');
	const [protectedHeader, payload, signature] = value;
	if (!(protectedHeader instanceof Uint8Array)) throw new Error('BoB header is not bytes');
	if (!(payload instanceof Uint8Array)) throw new Error('BoB payload is not bytes');
	if (!(signature instanceof Uint8Array)) throw new Error('BoB signature is not bytes');
	const header = decodeCbor(protectedHeader);
	if (!isCborMap(header)) throw new Error('BoB header is not a map');
	return [header, payload, signature];
}

/**
 * The device and issuer layers out of the container's payload. The first
 * layer is the issuer's when its header has an `iid` and the device's when it
 * has a `did`, and MTS1 forbids either header from carrying the other's key,
 * so one with both or neither is not a BoB bundle.
 */
function layers(payload: Uint8Array): { device: Layer | null; issuer: Layer } {
	const first = signatureLayer(decodeCbor(payload));
	const [header] = first;
	const isIssuer = 'iid' in header;
	const isDevice = 'did' in header;
	if (isIssuer === isDevice) throw new Error('BoB layer is neither issuer nor device signed');
	if (isIssuer) return { device: null, issuer: first };
	const issuer = signatureLayer(decodeCbor(first[1]));
	if (!('iid' in issuer[0]) || 'did' in issuer[0]) {
		throw new Error("BoB inner layer is not the issuer's");
	}
	return { device: first, issuer };
}

/** MTS6's temporal token, `@` and an ISO 8601 date, interval or recurrence. */
const TEMPORAL = /@[TRP0-9][A-Za-z0-9\-+:/]*/g;
/** MTS6's macro, a named condition. */
const MACRO = /#([A-Za-z][A-Za-z0-9_]*)/g;

/**
 * The interval and the names out of a travel condition.
 *
 * Everything here is deliberately shallow, and an interval is read only where
 * the expression as a whole cannot be true without it. That holds for a
 * temporal token outside every parenthesis, not under a `!`, in an expression
 * with no `|` and no second statement at that level: `&` binds tighter than
 * `|`, so with no top level `|` the expression is a conjunction and the token
 * is one of its terms. Anywhere else the interval may be one alternative of
 * several, or say when the ticket is *not* valid, and a validity shown wrong
 * is worse than one not shown at all. Two such intervals are left unread too,
 * since the validity is then their overlap. A recurrence (`@R…`) is a pattern
 * rather than one interval and is left in the raw string with the rest.
 */
function parseTravelCondition(raw: string): BobTravelCondition {
	const names = [...raw.matchAll(MACRO)].map((m) => m[1]);
	const condition: BobTravelCondition = { raw, validFrom: null, validUntil: null, names };

	// the paren depth at every position, and whether anything at the top
	// level offers an alternative
	const depth: number[] = [];
	let level = 0;
	let alternative = false;
	for (const c of raw) {
		if (c === '(') level++;
		depth.push(level);
		if (c === ')') level--;
		if (level === 0 && (c === '|' || c === ';')) alternative = true;
	}
	if (alternative) return condition;

	const required = [...raw.matchAll(TEMPORAL)].filter((m) => {
		if (depth[m.index] !== 0 || m[0].startsWith('@R')) return false;
		return !/!\s*$/.test(raw.slice(0, m.index));
	});
	if (required.length !== 1) return condition;
	const parts = required[0][0].slice(1).split('/');
	if (parts.length !== 2) return condition;
	const isStamp = (s: string) => /^\d{8}T\d{4}/.test(s);
	// an endpoint may be a duration (P7M) rather than a timestamp, and a
	// duration only means something against the endpoint it is measured from
	if (isStamp(parts[0])) condition.validFrom = expandTimestamp(parts[0]);
	if (isStamp(parts[1])) condition.validUntil = expandTimestamp(parts[1]);
	return condition;
}

/** A list of text, with whatever is not text or a number left out. */
function textList(value: CborValue | undefined): string[] {
	if (!Array.isArray(value)) return [];
	return value.flatMap((v) => (typeof v === 'string' || typeof v === 'number' ? [String(v)] : []));
}

/** The passenger categories, from the `tpc` entry in a claim's metadata. */
function readPassengers(entries: CborValue[]): BobPassengers[] {
	const out: BobPassengers[] = [];
	for (const entry of entries) {
		if (!isCborMap(entry)) continue;
		out.push({
			category: cborText(entry, 'cat'),
			count: cborText(entry, 'tra'),
			travelClass: cborText(entry, 'cls'),
			travellerIds: textList(entry['trs']),
			travellerNames: textList(entry['trn']),
			seats: textList(entry['sts'])
		});
	}
	return out;
}

const DURATION =
	/^P(?:(\d+)Y)?(?:(\d+)M)?(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/;

/**
 * An ISO 8601 duration in words, "PT90M" as "90 minutes". One with parts
 * this does not know comes back as written.
 */
export function describeDuration(value: string): string {
	const m = DURATION.exec(value);
	if (!m || value === 'P' || value.endsWith('T')) return value;
	const units = ['year', 'month', 'week', 'day', 'hour', 'minute', 'second'];
	const parts = units.flatMap((unit, i) => {
		const n = m[i + 1];
		if (n === undefined) return [];
		return [`${Number(n)} ${unit}${Number(n) === 1 ? '' : 's'}`];
	});
	return parts.join(' ');
}

/** The keys of `c_md` that are read into fields. */
const METADATA_KEYS = new Set('tid tpc toi sov toa rvl far pds pln tri'.split(' '));

/** One `c_md` entry's understood keys, into the claim. */
function readMetadata(claim: BobClaim, item: { [key: string]: CborValue }) {
	const text = (key: string) => cborText(item, key);
	claim.ticketId = text('tid') ?? claim.ticketId;
	claim.issuedAt = expandTimestamp(text('toi')) ?? claim.issuedAt;
	claim.validFrom = expandTimestamp(text('sov')) ?? claim.validFrom;
	claim.activatedAt = expandTimestamp(text('toa')) ?? claim.activatedAt;
	claim.relativeValidity = text('rvl') ?? claim.relativeValidity;
	claim.language = text('pln') ?? claim.language;
	claim.travellerId = text('tri') ?? claim.travellerId;
	if (isCborMap(item['far'])) {
		const far = item['far'];
		claim.fare = {
			amount: cborText(far, 'amt'),
			vat: cborText(far, 'vat'),
			currency: cborText(far, 'cur')
		};
	}
	claim.productIds.push(...textList(item['pds']));
	const categories = item['tpc'];
	if (Array.isArray(categories)) claim.passengers.push(...readPassengers(categories));
	for (const [k, v] of Object.entries(item)) {
		if (!METADATA_KEYS.has(k)) claim.other[k] = v;
	}
}

/**
 * A claim set. `c_md` is a list of single entry maps rather than one map.
 * MTS3 3 has the keys unique across the list, so it can be read as one
 * object, and the coordinated keys of MTS3 5 are picked out of it.
 */
function readClaim(participantId: string, value: CborValue): BobClaim {
	const claim: BobClaim = {
		participantId,
		ticketId: null,
		issuedAt: null,
		validFrom: null,
		activatedAt: null,
		relativeValidity: null,
		fare: null,
		productIds: [],
		language: null,
		travellerId: null,
		passengers: [],
		condition: null,
		definitionVersions: {},
		other: {}
	};
	if (!isCborMap(value)) return claim;
	for (const [key, entry] of Object.entries(value)) {
		if (key === 'c_tc' && typeof entry === 'string') {
			claim.condition = parseTravelCondition(entry);
		} else if (/^c_v[a-z]$/.test(key) && cborText(value, key) !== null) {
			// MTS3's schema has these as numbers and its example as text
			claim.definitionVersions[key] = String(entry);
		} else if (key === 'c_md' && Array.isArray(entry)) {
			for (const item of entry) if (isCborMap(item)) readMetadata(claim, item);
		} else {
			claim.other[key] = entry;
		}
	}
	return claim;
}

/** A JWK's members as text, or null when the value is not a map. */
function jwk(value: CborValue | undefined): Record<string, string> | null {
	if (value === undefined || !isCborMap(value)) return null;
	const out: Record<string, string> = {};
	for (const key of Object.keys(value)) {
		const text = cborText(value, key);
		if (text !== null) out[key] = text;
	}
	return out;
}

/**
 * The container version. MTS1 has it as CBOR encoded text inside a byte
 * string; plain text is accepted too, so a version written either way is read
 * rather than refused.
 */
function containerVersion(value: CborValue): string | null {
	const decoded = value instanceof Uint8Array ? decodeCbor(value) : value;
	if (typeof decoded === 'string') return decoded;
	if (typeof decoded === 'number') return String(decoded);
	return null;
}

/** The container: zlib, then a CBOR map carrying the version and the payload. */
function unwrap(data: Uint8Array): { version: string; payload: Uint8Array } {
	if (data.length < MIN_COMPRESSED || data.length > MAX_COMPRESSED) {
		throw new Error('not a BoB ticket');
	}
	// a zlib header: deflate in the low nibble, and the two bytes a multiple of 31
	if ((data[0] & 0x0f) !== 8 || (((data[0] << 8) | data[1]) % 31) !== 0) {
		throw new Error('not a BoB ticket');
	}
	const container = decodeCbor(unzlibSync(data));
	if (!isCborMap(container)) throw new Error('not a BoB container');
	const version = container['v'] === undefined ? null : containerVersion(container['v']);
	const payload = cborBytes(container, 'p');
	if (!version || !payload) throw new Error('not a BoB container');
	return { version, payload };
}

export function isBob(data: Uint8Array): boolean {
	try {
		const { version, payload } = unwrap(data);
		if (version !== CONTAINER_VERSION) return false;
		// a signature layer whose header names an issuer is the shape nothing
		// else shares
		layers(payload);
		return true;
	} catch {
		return false;
	}
}

export function parseBob(data: Uint8Array): BobTicket {
	const { version, payload } = unwrap(data);
	const { device, issuer } = layers(payload);
	const [issuerHeader, claimBytes, issuerSig] = issuer;

	const claims: BobClaim[] = [];
	const body = decodeCbor(claimBytes);
	if (isCborMap(body)) {
		for (const [participantId, sets] of Object.entries(body)) {
			// the claims for a participant are a list, one entry per ticket
			if (!Array.isArray(sets)) continue;
			for (const set of sets) claims.push(readClaim(participantId, set));
		}
	}

	return {
		containerVersion: version,
		device: device && {
			algorithm: cborText(device[0], 'alg'),
			deviceId: cborText(device[0], 'did'),
			keyId: cborText(device[0], 'kid'),
			signedAt: expandTimestamp(cborText(device[0], 't')),
			appId: cborText(device[0], 'app'),
			proximity: cborText(device[0], 'prx'),
			location: cborText(device[0], 'loc'),
			userAgent: cborText(device[0], 'ua'),
			signature: hex(device[2])
		},
		issuer: {
			algorithm: cborText(issuerHeader, 'alg'),
			issuerId: cborText(issuerHeader, 'iid'),
			keyId: cborText(issuerHeader, 'kid'),
			expires: expandTimestamp(cborText(issuerHeader, 'exp')),
			notBefore: expandTimestamp(cborText(issuerHeader, 'nbf')),
			deviceSignatureProvider: cborText(issuerHeader, 'dsp'),
			deviceSignatureId: cborText(issuerHeader, 'dsi'),
			miv: cborText(issuerHeader, 'miv'),
			tokenPublicKey: jwk(issuerHeader['tpk']),
			signature: hex(issuerSig)
		},
		claims
	};
}
