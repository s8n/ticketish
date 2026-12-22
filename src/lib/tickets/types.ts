// SPDX-FileCopyrightText: 2026 ave
// SPDX-License-Identifier: MIT OR EUPL-1.2

/** Core data model shared by the parsing pipeline and the UI. */

/** A raw record inside a UIC 918.x envelope (or DOSIPAS data sequence). */
export interface RawRecord {
	id: string;
	version: number;
	data: Uint8Array;
	/** Some issuers encode record lengths in UTF-8 characters instead of bytes. */
	utf8Length?: boolean;
}

/** A record after running through the record-parser registry. */
export interface ParsedRecord {
	id: string;
	version: number;
	raw: Uint8Array;
	/** Registry key of the parser that handled it, e.g. 'flex', 'db-bl'. */
	kind: string;
	data: unknown;
	error?: string;
}

export interface Uic9183Envelope {
	envelopeVersion: number;
	issuerRics: number;
	keyId: string;
	signature: Uint8Array;
	/** zlib-compressed signed payload (signature covers this). */
	signedData: Uint8Array;
	records: ParsedRecord[];
}

export interface DosipasEnvelope {
	headerVersion: number;
	securityProvider: number | string | null;
	keyId: number | null;
	endOfValidity: string | null; // ISO datetime (UTC)
	validityDuration: number | null; // seconds
	records: ParsedRecord[];
}

export type TicketContainer =
	| { kind: 'uic9183'; envelope: Uic9183Envelope }
	| { kind: 'dosipas'; envelope: DosipasEnvelope }
	| { kind: 'rsp6'; ticket: import('./rsp/rsp6.ts').Rsp6Ticket }
	| { kind: 'swisspass'; ticket: import('./swisspass/swisspass.ts').SwissPassTicket }
	| { kind: 'vdv'; barcode: import('./vdv/vdv.ts').VdvBarcode }
	| { kind: 'ssb'; envelope: import('./ssb/ssb.ts').SsbEnvelope }
	| { kind: 'renfe'; ticket: import('./renfe/renfe.ts').RenfeTicket }
	| { kind: 'ssb1'; ticket: import('./ssb/ssb1.ts').Ssb1Ticket }
	| { kind: 'tcdd'; ticket: import('./tcdd/tcdd.ts').TcddTicket }
	| { kind: 'trenitalia'; ticket: import('./trenitalia/trenitalia.ts').TrenitaliaTicket }
	| { kind: 'eav'; ticket: import('./eav/eav.ts').EavTicket }
	| { kind: 'elb'; ticket: import('./elb/elb.ts').ElbTicket }
	| { kind: 'mav'; ticket: import('./mav/mav.ts').MavTicket }
	| { kind: 'viarail'; ticket: import('./viarail/viarail.ts').ViaRailTicket }
	| { kind: 'bcbp'; ticket: import('./bcbp/bcbp.ts').BcbpTicket }
	| { kind: 'hzpp'; ticket: import('./hzpp/hzpp.ts').HzppTicket }
	| { kind: 'cd-legacy'; ticket: import('./cd/legacy.ts').CdLegacyTicket }
	| { kind: 'nsb'; ticket: import('./nsb/nsb.ts').NsbTicket }
	| { kind: 'bob'; ticket: import('./bob/bob.ts').BobTicket }
	| { kind: 'uz'; ticket: import('./uz/uz.ts').UzTicket }
	| { kind: 'sncf-eticket'; ticket: import('./sncf/eticket.ts').SncfETicket }
	| { kind: 'sncf-ter'; ticket: import('./sncf/ter.ts').SncfTerTicket }
	| { kind: 'sncf-card'; card: import('./sncf/card.ts').SncfCard }
	| { kind: 'kbv-eau'; certificate: import('./kbv/eau.ts').EauCertificate }
	| { kind: 'text'; text: string }
	| { kind: 'unknown' };

/**
 * How the payload was encoded in the symbol it was read from, as reported by
 * the decoder. Enough to re-encode the same bytes into the same kind of
 * symbol; see input/render.ts for what carries over and what does not.
 */
export interface BarcodeSymbology {
	/** zxing format name, e.g. "Aztec", "PDF417", "QRCode", "DataMatrix". */
	format: string;
	/** "L"/"M"/"Q"/"H" for QR, a percentage for Aztec and PDF417, else blank. */
	ecLevel?: string;
	/** Aztec layer count or QR version as a number; DataMatrix as "24x64". */
	version?: string;
	/**
	 * True when the content was found in one of the symbology's text modes
	 * rather than its binary one. Which of the two the issuer used decides the
	 * whole codeword stream, so it has to be reproduced to get the same symbol.
	 * Undefined when the decoder did not say.
	 */
	textMode?: boolean;
	/** QR mask pattern, 0-7. Undefined for the other formats. */
	dataMask?: number;
	/**
	 * The symbol's size in modules, as read off the scan. Undefined where the
	 * decoder does not reconstruct it (PDF417). This is the one unambiguous
	 * measure of the symbol: `version` means different sizes in different
	 * numberings, and the decoder does not always say which one it used.
	 */
	size?: { width: number; height: number };
}

/** Where a scanned payload came from. */
export interface TicketSource {
	kind: 'image' | 'pdf' | 'pkpass' | 'camera' | 'raw' | 'pasted';
	fileName?: string;
	/** Non-barcode context, e.g. Apple Wallet pass.json fields. */
	passInfo?: PkpassInfo;
}

export interface PkpassInfo {
	description?: string;
	organizationName?: string;
	style?: string;
	fields: { label?: string; key?: string; value: unknown }[];
}

export interface ParsedTicket {
	id: string;
	source: TicketSource;
	symbology?: BarcodeSymbology;
	raw: Uint8Array;
	container: TicketContainer;
	scannedAt: number;
}
