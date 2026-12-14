// SPDX-FileCopyrightText: 2026 ave
// SPDX-License-Identifier: MIT OR EUPL-1.2

/**
 * IATA Bar Coded Boarding Pass (BCBP), format M: the printable ASCII record
 * in the PDF417, Aztec, DataMatrix or QR code on an airline boarding pass.
 *
 * Written against the material in `standards/flights/` (gitignored, since
 * Resolution 792 is sold rather than published): the BCBP Implementation
 * Guide, seventh edition, which explains the record and defines the
 * arithmetic behind items 6, 10 and 17, and Resolution 792's own item and
 * value tables at version 3, which fix the offsets and say what each code
 * means. The change notes for versions 7 and 8 are there too. The layout is
 * checked against passes from seven airlines on four continents.
 *
 * Codes the tables leave to a later version or to another body are shown as
 * issued rather than labelled from a guess. The selectee indicator is the one
 * to watch: version 3 defines "0" and "1", and the seventh edition guide adds
 * a "3" whose meaning it hands to the TSA without naming it.
 *
 * A record is three kinds of field bolted together:
 *
 * - a fixed 23 character head naming the passenger, then 37 fixed characters
 *   per flight leg, which every pass has to carry;
 * - after each leg, a conditional field whose length that leg declares in
 *   item 6. The first leg's holds the items that describe the whole booking
 *   (item 10 counts them), then the ones that describe that leg (item 17),
 *   then whatever the airline wanted to put in item 4. Later legs get the
 *   last two only;
 * - an optional signature after the last leg, introduced by a "^". It covers
 *   everything in front of it except items 25 to 29, which are the "^" and
 *   the two fields describing the signature itself.
 *
 * Every one of those lengths is written in the record, so an issuer that
 * stops early or pads past the end stays readable: the lengths are believed,
 * and anything left over is kept as `trailing` rather than guessed at.
 *
 * What the format leaves out is the year and the time of day. A leg carries
 * only a day of the year, and the issuing date (item 22) carries a day plus
 * the last digit of its year. Where item 22 is filled in it fixes the flight
 * year and `flightDate` is a full date. Where it is blank nothing in the
 * record says which year the flight was in, so the year is dropped rather
 * than guessed from today: `flightDate` is null and `yearlessFlightDate`
 * holds the month and day.
 */
import { ascii, isPrintableAscii } from '../bytes.ts';
import { meaningful } from '../format.ts';
import {
	dayOfYearDate,
	isDayOfYear,
	lastDigitYear,
	yearlessDay,
	type YearlessDay
} from '../dates.ts';

/** Format code, leg count, passenger name, electronic ticket indicator. */
const HEAD = 23;
/** The mandatory items every leg repeats, item 7 through item 6. */
const LEG = 37;

/**
 * Cabin, as IATA Resolution 728 designates it. Item 71 is the compartment
 * the passenger travels in rather than the fare they bought, though issuers
 * that print an itinerary receipt tend to put the booking class here instead.
 * Either way the letters mean the same thing.
 */
const CABINS: Record<string, string> = {
	R: 'Supersonic',
	P: 'First (premium)',
	F: 'First',
	A: 'First (discounted)',
	J: 'Business (premium)',
	C: 'Business',
	D: 'Business (discounted)',
	I: 'Business (discounted)',
	Z: 'Business (discounted)',
	W: 'Premium economy',
	S: 'Economy',
	Y: 'Economy',
	B: 'Economy (discounted)',
	H: 'Economy (discounted)',
	K: 'Economy (discounted)',
	L: 'Economy (discounted)',
	M: 'Economy (discounted)',
	N: 'Economy (discounted)',
	Q: 'Economy (discounted)',
	T: 'Economy (discounted)',
	V: 'Economy (discounted)',
	X: 'Economy (discounted)',
	G: 'Economy (discounted)',
	O: 'Economy (discounted)',
	U: 'Economy (discounted)',
	E: 'Economy (discounted)'
};

/** Item 113, which is how far through the airport the passenger has got. */
const PASSENGER_STATUS: Record<string, string> = {
	'0': 'Ticket issued, not checked in',
	'1': 'Checked in',
	'2': 'Baggage checked, passenger not checked in',
	'3': 'Checked in, baggage checked',
	'4': 'Passed security',
	'5': 'Passed the gate exit, coupon used',
	'6': 'Transit',
	'7': 'Standby',
	'8': 'Boarding pass revalidated',
	'9': 'Original boarding line used at ticket issuance',
	A: 'Up- or downgrade needed at close out'
};

/**
 * Item 15. Who the passenger is, to the extent the airline records it. The
 * digits are version 3's; "X" and "U" are what version 8 took out of the
 * letters it had reserved, and are the only change that version made.
 */
const PASSENGER_DESCRIPTION: Record<string, string> = {
	'0': 'Adult',
	'1': 'Male',
	'2': 'Female',
	'3': 'Child',
	'4': 'Infant',
	'5': 'No passenger (cabin baggage)',
	'6': 'Adult travelling with an infant',
	'7': 'Unaccompanied minor',
	X: 'Unspecified',
	U: 'Undisclosed'
};

/** Item 12: where the passenger started the check-in. */
const CHECK_IN_SOURCE: Record<string, string> = {
	W: 'Web',
	K: 'Airport kiosk',
	R: 'Remote or off site kiosk',
	M: 'Mobile device',
	O: 'Airport agent',
	T: 'Town agent',
	V: 'Third party vendor'
};

/**
 * Item 14: where the pass itself was printed, which the guide points out need
 * not be where the passenger checked in. Not the same list as item 12's: this
 * one has a transfer kiosk, which is a place you can only print at.
 */
const ISSUANCE_SOURCE: Record<string, string> = {
	W: 'Web',
	K: 'Airport kiosk',
	X: 'Transfer kiosk',
	R: 'Remote or off site kiosk',
	M: 'Mobile device',
	O: 'Airport agent',
	T: 'Town agent',
	V: 'Third party vendor'
};

/** Item 18. Version 3's two values; the "3" a later version added is not here. */
const SELECTEE: Record<string, string> = {
	'0': 'Not a selectee',
	'1': 'Selectee'
};

/** Item 108, which is about the passenger's travel documents, not this one. */
const DOCUMENT_VERIFICATION: Record<string, string> = {
	'0': 'Not required',
	'1': 'Required',
	'2': 'Performed'
};

/**
 * Item 89, the industry discount the ticket was sold under, as Recommended
 * Practice 1788 classifies them. Most of the values are themselves the trade
 * abbreviation rather than a description, so that is what they are shown as.
 *
 * "0" is IDN1, positive space, in the list, and is left unlabelled: at least
 * one airline writes it on ordinary fares, where it fills the field rather
 * than claiming an industry discount, so the code is shown as issued.
 */
const ID_AD: Record<string, string> = {
	'1': 'IDN2, space available',
	'2': 'IDB1, positive space',
	'3': 'IDB2, space available',
	'4': 'AD',
	'5': 'DG',
	'6': 'DM',
	'7': 'GE',
	'8': 'IG',
	'9': 'RG',
	A: 'UD',
	B: 'ID, unclassified industry discount',
	C: 'IDFS1',
	D: 'IDFS2',
	E: 'IDR1',
	F: 'IDR2'
};

/** Item 16. The guide's own section on itinerary receipts is where "I" is. */
const DOCUMENT_TYPES: Record<string, string> = {
	B: 'Boarding pass',
	I: 'Itinerary receipt'
};

/** Item 23 and its two non-consecutive counterparts, as item 23's note lays them out. */
export interface BcbpBagTag {
	/** "0" interline, "1" fall-back, "2" interline rush. */
	leadingDigit: string;
	leadingDigitLabel: string | null;
	/** The bag tag's carrier, by IATA numeric code. */
	carrierNumericCode: string;
	/** First tag in the series, without the carrier code in front of it. */
	initialTagNumber: string;
	/**
	 * How many consecutive tags the series holds, 1 upwards. A count of 0 is
	 * kept as it is: it may be how passes before version 7 wrote a single
	 * bag, which nothing in the record says, so it is not read as one.
	 */
	count: number;
	/** The thirteen characters as issued. */
	raw: string;
}

export interface BcbpLeg {
	/** Item 7, the booking reference with the operating carrier. */
	pnr: string;
	fromAirport: string;
	toAirport: string;
	/** Item 42, the IATA designator of the airline that flies the leg. */
	operatingCarrier: string;
	/** Item 43, without the leading zeros the record pads it with. */
	flightNumber: string | null;
	/** Item 46, day of the year. 1 January is day 1; the year is not in the record. */
	dayOfFlight: number | null;
	/**
	 * The day resolved to a calendar date against the issuing date. Null when
	 * the pass has no issuing date, since then nothing gives the year.
	 */
	flightDate: string | null;
	/** The day as a month and day, where there is no year to put it in. */
	yearlessFlightDate: YearlessDay | null;
	/** Item 71, the cabin code. */
	compartment: string | null;
	compartmentLabel: string | null;
	/** Item 104, with the leading zeros of the row number dropped. */
	seat: string | null;
	/** Item 107, the check-in sequence number. */
	sequence: string | null;
	passengerStatus: string | null;
	passengerStatusLabel: string | null;
	/** Item 142, the operating carrier's IATA numeric (accounting) code. */
	airlineNumericCode: string | null;
	/** Item 143, the last ten digits of the electronic ticket number. */
	documentSerial: string | null;
	/**
	 * Item 18, which United States travel requires. Version 3 defines "0" and
	 * "1"; the seventh edition guide adds a "3" and says the vetting statuses
	 * are the TSA's to define, so that one gets no label.
	 */
	selectee: string | null;
	selecteeLabel: string | null;
	/** Item 108, whether the passenger's travel documents need checking. */
	documentVerification: string | null;
	documentVerificationLabel: string | null;
	/** Item 19, the airline whose flight number the ticket was sold under. */
	marketingCarrier: string | null;
	/** Item 20, the airline whose programme the number below belongs to. */
	frequentFlyerAirline: string | null;
	/**
	 * Item 236. Carries its own airline designator in front of the number on
	 * the carriers that write it that way, so it is not always just digits.
	 */
	frequentFlyerNumber: string | null;
	/** Item 89, the industry discount the ticket was sold under. */
	idAdIndicator: string | null;
	idAdIndicatorLabel: string | null;
	/** Item 118, as issued: "20K", "2PC". */
	freeBaggageAllowance: string | null;
	/** The same spelled out, where it is a count and one of the three units. */
	freeBaggageAllowanceLabel: string | null;
	/** Item 254, whether the passenger may use the priority security lane. */
	fastTrack: boolean | null;
	/** Item 4, which the standard leaves entirely to the airline. */
	airlineUse: string | null;
}

export interface BcbpSecurity {
	/** Item 28, which says which algorithm signed the record. */
	type: string | null;
	/** Item 30, the signature itself, as issued. */
	data: string;
}

export interface BcbpTicket {
	/** Item 9, the version of Resolution 792 the record was written to. */
	version: number | null;
	/** Item 5, however many legs the record claims. */
	legCount: number;
	/** Item 11, as issued: surname, then "/", then given name and any title. */
	passengerName: string;
	surname: string;
	givenName: string | null;
	/**
	 * Item 253. True for an electronic ticket, false for anything else, null
	 * where the issuer left the field blank, as Vueling does. Nothing after it
	 * moves: the blank holds the field's place.
	 */
	electronicTicket: boolean | null;
	/** Item 253 as issued, for the values other than "E" that later versions add. */
	electronicTicketIndicator: string | null;
	legs: BcbpLeg[];
	passengerDescription: string | null;
	passengerDescriptionLabel: string | null;
	sourceOfCheckIn: string | null;
	sourceOfCheckInLabel: string | null;
	sourceOfIssuance: string | null;
	sourceOfIssuanceLabel: string | null;
	/**
	 * True where item 14 was read from past the end of the record rather than
	 * from a field the record declared. See `undeclaredIssuance`.
	 */
	sourceOfIssuanceUndeclared: boolean;
	/** Item 22, resolved the same way a flight date is. */
	issueDate: string | null;
	documentType: string | null;
	documentTypeLabel: string | null;
	/** Item 21, the airline that issued the pass, which need not be the carrier. */
	issuerDesignator: string | null;
	/** Items 23, 31 and 32, in that order, skipping the ones left blank. */
	bagTags: BcbpBagTag[];
	security: BcbpSecurity | null;
	/**
	 * What the year in `flightDate` was worked out from, since no year is in
	 * the leg. "issue" means the issuing date fixed it, which it does whenever
	 * item 22 is filled in; null means nothing in the record could, and the
	 * flight dates carry no year.
	 */
	yearFrom: 'issue' | null;
	/** Whatever followed the last field the record accounted for. */
	trailing: string | null;
}

/**
 * Item 14 written where it would sit had the record declared its conditional
 * items, after a leg that declares none.
 *
 * Pegasus writes "00" in item 6, then six blanks and one letter after the
 * leg. Counted from the end of the leg, the blanks are where the ">", the
 * version, the length and items 15 and 12 would go, and the letter falls on
 * item 14. The letters on the passes seen fit what the pass was issued at,
 * airport agent, kiosk thermal print or web on a phone, so it is read as
 * item 14 even though the record does not declare it.
 */
function undeclaredIssuance(rest: string): string | null {
	return /^ {6}[A-Z]$/.test(rest) ? rest[6] : null;
}

/** Two ASCII hex digits, which is how the record writes its own lengths. */
function fieldSize(value: string): number | null {
	if (/^\s*$/.test(value)) return 0; // an issuer that leaves it blank means none
	if (!/^[0-9A-Fa-f]{2}$/.test(value)) return null;
	return parseInt(value, 16);
}

/** A day of the year, or null where the field is blank or not a day. */
function dayOfYear(value: string): number | null {
	if (!/^\d{3}$/.test(value)) return null;
	const day = Number(value);
	return isDayOfYear(day) ? day : null;
}

/**
 * Item 22: the last digit of a year, then the day of it. Only the digit is
 * there, so the decade is assumed the way `lastDigitYear` explains.
 */
function issuingDate(value: string, now: Date): { year: number; day: number } | null {
	if (!/^\d{4}$/.test(value)) return null;
	const day = dayOfYear(value.slice(1));
	const year = lastDigitYear(Number(value[0]), now);
	return day !== null && year !== null ? { year, day } : null;
}

/**
 * The calendar date a leg's day of the year stands for.
 *
 * A pass is issued before the flight, so the issuing date fixes the year: the
 * same one when the flight falls later in it, the next one when it falls
 * earlier. Without an issuing date there is nothing in the record to count
 * from, and the caller keeps the day without a year.
 */
function flightDate(day: number, issued: { year: number; day: number }): string | null {
	return dayOfYearDate(day >= issued.day ? issued.year : issued.year + 1, day);
}

/** Leading zeros are padding here, not part of the number. */
const unpad = (value: string) => meaningful(value)?.replace(/^0+(?=.)/, '') ?? null;

/** A one character code, or null where the issuer left it blank. */
const code = (value: string) => (value.trim() === '' ? null : value.trim());

const label = (map: Record<string, string>, value: string | null) =>
	value === null ? null : (map[value] ?? null);

/**
 * Item 118 spelled out. Resolution 722 writes an allowance as a count and one
 * of three units, so "23K" is 23 kilos and "2PC" two pieces. Anything not in
 * that shape keeps to the field as issued, which is what the pass prints.
 */
const BAGGAGE_UNITS: Record<string, [string, string]> = {
	K: ['kg', 'kg'],
	L: ['lb', 'lb'],
	PC: ['piece', 'pieces']
};

function baggageAllowance(value: string | null): string | null {
	const parts = value === null ? null : /^(\d+)(K|L|PC)$/.exec(value);
	if (!parts) return value;
	const [singular, plural] = BAGGAGE_UNITS[parts[2]];
	return `${parts[1]} ${Number(parts[1]) === 1 ? singular : plural}`;
}

/** The first digit of a bag tag, as item 23's note lists them. */
const BAG_TAG_KIND: Record<string, string> = {
	'0': 'Interline',
	'1': 'Fall-back',
	'2': 'Interline rush'
};

function bagTag(raw: string): BcbpBagTag | null {
	if (!/^\d{13}$/.test(raw) || meaningful(raw) === null) return null;
	return {
		leadingDigit: raw[0],
		leadingDigitLabel: BAG_TAG_KIND[raw[0]] ?? null,
		carrierNumericCode: raw.slice(1, 4),
		initialTagNumber: raw.slice(4, 10),
		count: Number(raw.slice(10, 13)),
		raw
	};
}

/**
 * A record reader that never runs off the end. An issuer that stopped writing
 * short of a length it declared leaves blanks behind rather than an error,
 * which is what a scanner at a gate does with the same pass.
 */
class Reader {
	constructor(
		private readonly s: string,
		public at = 0
	) {}

	/** The next n characters, blank filled where the record stopped short. */
	take(n: number): string {
		const value = this.s.slice(this.at, this.at + n);
		this.at += n;
		return value.padEnd(n, ' ');
	}

	/** The same, but never past a length some outer field already declared. */
	bounded(n: number, limit: number): string {
		return this.take(Math.max(0, Math.min(n, limit - this.at)));
	}

	get rest(): string {
		return this.s.slice(this.at);
	}
}

export function isBcbp(data: Uint8Array): boolean {
	if (data.length < HEAD + LEG) return false;
	if (!isPrintableAscii(data)) return false;
	const s = ascii(data);
	// Version 3 caps an itinerary at four legs, to keep the symbol printable.
	// Format S, the single leg one, was dropped from the standard in 2007.
	if (s[0] !== 'M' || !/^[1-4]$/.test(s[1])) return false;

	// The first leg is what settles it: three letter airport codes on either
	// side of a designator, a day that is a day, and a length written in hex.
	const leg = s.slice(HEAD, HEAD + LEG);
	return (
		/^[A-Z]{3}$/.test(leg.slice(7, 10)) &&
		/^[A-Z]{3}$/.test(leg.slice(10, 13)) &&
		/^[A-Z0-9]{2}[A-Z0-9 ]$/.test(leg.slice(13, 16)) &&
		dayOfYear(leg.slice(21, 24)) !== null &&
		fieldSize(leg.slice(35, 37)) !== null
	);
}

export function parseBcbp(data: Uint8Array, now: Date = new Date()): BcbpTicket {
	if (!isBcbp(data)) throw new Error('not a BCBP record');
	const s = ascii(data);
	const r = new Reader(s);

	r.take(1); // item 1, the format code, which isBcbp has already checked
	const legCount = Number(r.take(1));
	const passengerName = r.take(20).trim();
	const indicator = code(r.take(1));

	let version: number | null = null;
	let issued: { year: number; day: number } | null = null;
	let issueDate: string | null = null;
	let passengerDescription: string | null = null;
	let sourceOfCheckIn: string | null = null;
	let sourceOfIssuance: string | null = null;
	let documentType: string | null = null;
	let issuerDesignator: string | null = null;
	const bagTags: BcbpBagTag[] = [];
	let firstDeclared: number | null = null;
	const legs: BcbpLeg[] = [];

	for (let i = 0; i < legCount && r.at < s.length; i++) {
		const pnr = r.take(7).trim();
		const fromAirport = r.take(3);
		const toAirport = r.take(3);
		const operatingCarrier = r.take(3).trim();
		const flightNumber = unpad(r.take(5));
		const day = dayOfYear(r.take(3));
		const compartment = code(r.take(1));
		const seat = unpad(r.take(4));
		const sequence = unpad(r.take(5));
		const passengerStatus = code(r.take(1));

		// Item 6 is how much of what follows belongs to this leg. Nothing past
		// it is read, so a leg that declares none is followed straight by the
		// next one and an issuer that pads the symbol does not shift anything.
		const declared = fieldSize(r.take(2)) ?? 0;
		if (i === 0) firstDeclared = declared;
		const conditionalEnd = Math.min(r.at + declared, s.length);

		// The items describing the whole booking ride along with the first leg,
		// behind a ">" and the version of the standard they were written to.
		if (i === 0 && r.at < conditionalEnd && s[r.at] === '>') {
			r.take(1);
			const digit = r.take(1);
			version = /^\d$/.test(digit) ? Number(digit) : null;
			const uniqueSize = fieldSize(r.take(2)) ?? 0;
			const unique = new Reader(r.bounded(uniqueSize, conditionalEnd));
			passengerDescription = code(unique.take(1));
			sourceOfCheckIn = code(unique.take(1));
			sourceOfIssuance = code(unique.take(1));
			issued = issuingDate(unique.take(4), now);
			issueDate = issued ? dayOfYearDate(issued.year, issued.day) : null;
			documentType = code(unique.take(1));
			issuerDesignator = code(unique.take(3));
			for (const tag of [unique.take(13), unique.take(13), unique.take(13)]) {
				const parsed = bagTag(tag);
				if (parsed) bagTags.push(parsed);
			}
		}

		// Then the items describing this leg, counted by item 17.
		let repeated = new Reader('');
		if (r.at < conditionalEnd) {
			const repeatedSize = fieldSize(r.take(2)) ?? 0;
			repeated = new Reader(r.bounded(repeatedSize, conditionalEnd));
		}
		const airlineNumericCode = meaningful(repeated.take(3));
		const documentSerial = meaningful(repeated.take(10));
		const selectee = code(repeated.take(1));
		const documentVerification = code(repeated.take(1));
		const marketingCarrier = code(repeated.take(3));
		const frequentFlyerAirline = code(repeated.take(3));
		const frequentFlyerNumber = meaningful(repeated.take(16));
		const idAdIndicator = code(repeated.take(1));
		const freeBaggageAllowance = meaningful(repeated.take(3));
		const fast = code(repeated.take(1));

		// Item 4 is the rest of what the leg declared, and is the airline's own.
		const airlineUse = meaningful(s.slice(r.at, conditionalEnd));
		r.at = Math.max(r.at, conditionalEnd);

		legs.push({
			pnr,
			fromAirport,
			toAirport,
			operatingCarrier,
			flightNumber,
			dayOfFlight: day,
			flightDate: day === null || !issued ? null : flightDate(day, issued),
			yearlessFlightDate: day === null || issued ? null : yearlessDay(day),
			compartment,
			compartmentLabel: label(CABINS, compartment),
			seat,
			sequence,
			passengerStatus,
			passengerStatusLabel: label(PASSENGER_STATUS, passengerStatus),
			airlineNumericCode,
			documentSerial,
			selectee,
			selecteeLabel: label(SELECTEE, selectee),
			documentVerification,
			documentVerificationLabel: label(DOCUMENT_VERIFICATION, documentVerification),
			marketingCarrier,
			frequentFlyerAirline,
			frequentFlyerNumber,
			idAdIndicator,
			idAdIndicatorLabel: label(ID_AD, idAdIndicator),
			freeBaggageAllowance,
			freeBaggageAllowanceLabel: baggageAllowance(freeBaggageAllowance),
			fastTrack: fast === null ? null : fast === 'Y',
			airlineUse
		});
	}

	// A signature, where the local security administration asks for one. What
	// it covers is the record in front of it, which reads the same either way.
	let security: BcbpSecurity | null = null;
	if (s[r.at] === '^') {
		r.take(1);
		const type = code(r.take(1));
		const length = fieldSize(r.take(2));
		if (length !== null) security = { type, data: r.take(length).trim() };
	}

	let rest = r.rest;
	let sourceOfIssuanceUndeclared = false;
	if (legCount === 1 && firstDeclared === 0 && security === null) {
		const undeclared = undeclaredIssuance(rest);
		if (undeclared) {
			sourceOfIssuance = undeclared;
			sourceOfIssuanceUndeclared = true;
			rest = '';
		}
	}

	const [surname, givenName] = passengerName.split('/');
	return {
		version,
		legCount,
		passengerName,
		surname: surname ?? passengerName,
		givenName: givenName?.trim() || null,
		electronicTicket: indicator === null ? null : indicator === 'E',
		electronicTicketIndicator: indicator,
		legs,
		passengerDescription,
		passengerDescriptionLabel: label(PASSENGER_DESCRIPTION, passengerDescription),
		sourceOfCheckIn,
		sourceOfCheckInLabel: label(CHECK_IN_SOURCE, sourceOfCheckIn),
		sourceOfIssuance,
		sourceOfIssuanceLabel: label(ISSUANCE_SOURCE, sourceOfIssuance),
		sourceOfIssuanceUndeclared,
		issueDate,
		documentType,
		documentTypeLabel: label(DOCUMENT_TYPES, documentType),
		issuerDesignator,
		bagTags,
		security,
		yearFrom: issued ? 'issue' : null,
		trailing: meaningful(rest)
	};
}
