// SPDX-FileCopyrightText: 2026 ave
// SPDX-License-Identifier: MIT OR EUPL-1.2

/**
 * SNCF reduction cards, Carte Avantage and Carte Liberté: a 125 character
 * Aztec opening with `h`, a medium character and `FV`. It is a sibling of the
 * e-billet, with the header ELB has in the same place.
 *
 * No specification is published. The layout is read from two descriptions of
 * it, and the parser here is written from them rather than ported:
 *
 *   https://github.com/NeoRail/train-barcode-kaitai-spec
 *   (sncf/sncf-carte-avantage.ksy, CC0)
 *   https://community.kde.org/KDE_PIM/KItinerary/SNCF_Barcodes
 *
 * SNCF writes placeholders over what would identify the holder or date the
 * card: Xs for the names, 01/01/2020 for the date of birth and 31/12/2999 for
 * the end of validity. They are read as nothing, so a card with real values
 * in those fields still shows them.
 */
import { isLatin1Text, latin1 } from '../bytes.ts';
import { calendarDate } from '../dates.ts';
import { readElbHeader } from '../elb/elb.ts';
import { unidentifiedChars, type Range, type UnidentifiedField } from '../unidentified.ts';

export interface SncfCard {
	cardNumber: string;
	/**
	 * KDE describes this as the first day of validity and the kaitai spec as
	 * the date of purchase.
	 */
	startDate: string | null;
	/** Null where the card carries the placeholder, as most do. */
	validUntil: string | null;
	surname: string | null;
	forename: string | null;
	dateOfBirth: string | null;
	travelClass: string;
	tariffCode: string | null;
	/** What the card is, from its tariff code. */
	productName: string | null;
	/** Null where the header has zeros for it. */
	pnr: string | null;
	documentNumber: string | null;
	/** 0 is a specimen and 1 a production card, as on the e-billet. */
	specimen: boolean;
	barcodeVersion: string;
	unidentified: UnidentifiedField[];
}

const LENGTH = 125;
const NO_END = '2999-12-31';
const NO_BIRTH_DATE = '2020-01-01';

/**
 * Tariff codes that name a card, from the ones seen on tickets and cards:
 * https://trainticket.wiki/ticket-standards/domestic-standards/france/
 */
const CARDS: Record<string, string> = {
	CJ11: 'Carte Jeune',
	CW00: 'Carte Avantage Adulte',
	CW11: 'Carte Avantage Adulte',
	CW25: 'Carte Avantage Adulte',
	JE00: 'Carte Avantage Jeune',
	LB00: 'Carte Liberté',
	SE00: 'Carte Avantage Senior',
	SR50: 'Carte Senior'
};

const UNIDENTIFIED: readonly Range[] = [[23, 33, 'Zeros on every card described so far.']];

export function isSncfCard(data: Uint8Array): boolean {
	return data.length === LENGTH && isLatin1Text(data) && /^h[0-9A-Z]FV/.test(latin1(data));
}

function date(value: string): string | null {
	const m = value.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
	return m ? calendarDate(+m[3], +m[2], +m[1]) : null;
}

export function parseSncfCard(data: Uint8Array): SncfCard {
	if (!isSncfCard(data)) throw new Error('not an SNCF card barcode');
	const s = latin1(data);
	const { pnr, ticketNumber, specimen, barcodeVersion } = readElbHeader(s);

	const unlessZeros = (value: string) => (/^[0 ]*$/.test(value) ? null : value.trim());
	const name = (value: string) => (/^X*$/.test(value.trim()) ? null : value.trim());
	const until = date(s.slice(43, 53));
	const born = date(s.slice(115, 125));
	const tariffCode = s.slice(111, 115).trim() || null;

	return {
		cardNumber: s.slice(53, 72).trim(),
		startDate: date(s.slice(33, 43)),
		validUntil: until === NO_END ? null : until,
		surname: name(s.slice(72, 91)),
		forename: name(s.slice(91, 110)),
		dateOfBirth: born === NO_BIRTH_DATE ? null : born,
		travelClass: s[110],
		tariffCode,
		productName: (tariffCode && CARDS[tariffCode]) || null,
		pnr: unlessZeros(pnr),
		documentNumber: unlessZeros(ticketNumber),
		specimen,
		barcodeVersion,
		unidentified: unidentifiedChars(s, UNIDENTIFIED)
	};
}
