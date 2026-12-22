// SPDX-FileCopyrightText: 2026 ave
// SPDX-License-Identifier: MIT OR EUPL-1.2

/**
 * TCDD, SSB1 (as used by VR) and Trenitalia. All payloads are built by the
 * test; the field layouts they exercise were established from real tickets
 * but no real ticket data appears here.
 */
import { describe, expect, it } from 'vitest';
import { parsePayload } from '../src/lib/tickets/parse.ts';
import { loadTcddStations, tcddStationName } from '../src/lib/tickets/tcdd/stations.ts';
import { parseTcdd } from '../src/lib/tickets/tcdd/tcdd.ts';
import { fmtZoned } from '../src/lib/tickets/format.ts';
import { tcddClassic as classic, tcddModern as modern } from './helpers/tcdd.ts';
import { buildSsb1 as ssb1 } from './helpers/ssb1.ts';
import { parseSsb1, SSB1_TICKET_TYPES } from '../src/lib/tickets/ssb/ssb1.ts';
import { describeYearlessDay } from '../src/lib/tickets/dates.ts';
import TrenitaliaView from '../src/lib/components/TrenitaliaView.svelte';
import { renderedText } from './helpers/render.ts';
import { parseTrenitalia } from '../src/lib/tickets/trenitalia/trenitalia.ts';
import { BitWriter, ascii } from './helpers/build.ts';
import { expectCoveredOnce } from './helpers/coverage.ts';

describe('TCDD tickets', () => {
	it('parses the older layout', () => {
		const c = parsePayload(ascii(classic.join('$')));
		expect(c.kind).toBe('tcdd');
		if (c.kind !== 'tcdd') return;
		expect(c.ticket.variant).toBe('classic');
		expect(c.ticket.ticketNumber).toBe('240010TESTTKT1');
		expect(c.ticket.pnr).toBe('TESTPNR01');
		expect(c.ticket.printedPnr).toBe('TESTPNR01');
		expect(c.ticket.departure).toBe('2024-05-19T10:30');
		expect(c.ticket.purchased).toBe('2024-05-01T12:15');
		expect(c.ticket.booked).toBeNull();
		expect(c.ticket.trainNumber).toBe('12345');
		expect(c.ticket.originCode).toBe('111111111');
		expect(c.ticket.destinationCode).toBe('222222222');
		expect(c.ticket.coach).toBe('7');
		expect(c.ticket.seat).toBe('12b');
		expect(c.ticket.price).toBe('150.00');
		expect(c.ticket.fullPrice).toBe('200.00');
		expect(c.ticket.checksum).toMatch(/^[0-9a-f]{40}$/);
	});

	it('parses the newer layout, which starts with a separator', () => {
		const payload = ascii(modern.join('$'));
		// the magic is no longer the first thing in the record
		expect(new TextDecoder().decode(payload).startsWith('$')).toBe(true);
		const c = parsePayload(payload);
		expect(c.kind).toBe('tcdd');
		if (c.kind !== 'tcdd') return;
		expect(c.ticket.variant).toBe('tcddprod');
		expect(c.ticket.ticketNumber).toBe('T24TESTPNR000000000001');
		expect(c.ticket.pnr).toBe('24TESTPN');
		// the ticket prints it with an "S" in front, as the older layout carries it
		expect(c.ticket.printedPnr).toBe('S24TESTPN');
		expect(c.ticket.trainNumber).toBe('54321');
		expect(c.ticket.originCode).toBe('5');
		expect(c.ticket.destinationCode).toBe('345');
		expect(c.ticket.seat).toBe('21');
		expect(c.ticket.price).toBe('999.0');
		// written in UTC, unlike the older layout's purchase time
		expect(c.ticket.purchased).toBeNull();
		expect(c.ticket.booked).toBe('2024-05-01T09:45:07Z');
		expect(c.ticket.checksum).toMatch(/^[0-9a-f]{40}$/);
	});

	it('shows the newer layout\'s booking time in Turkish time', () => {
		const t = parseTcdd(ascii(modern.join('$')));
		// three hours ahead of the UTC the record writes
		expect(fmtZoned(t.booked, 'Europe/Istanbul')).toBe('01.05.2024 12:45');
	});

	it('drops a zeroed departure time rather than claiming midnight', () => {
		const c = parsePayload(ascii(modern.join('$')));
		expect(c.kind).toBe('tcdd');
		if (c.kind !== 'tcdd') return;
		expect(c.ticket.departure).toBe('2024-05-19');
	});

	it('leaves out a departure that is not a date', () => {
		const impossible = [...classic];
		impossible[6] = '20240230103000';
		const c = parsePayload(ascii(impossible.join('$')));
		expect(c.kind).toBe('tcdd');
		if (c.kind !== 'tcdd') return;
		expect(c.ticket.departure).toBeNull();
	});

	it('refuses to parse a record that is not one, the way the detector would', () => {
		expect(() => parseTcdd(ascii('NOT_TCDD$1$2$3$4$5$6$7$8$9$10$11$12$13$14$15$16$17$18$19$20'))).toThrow(
			/not a TCDD record/
		);
	});

	it('keeps a midnight departure in the older layout, which never zeroes it', () => {
		const midnight = [...classic];
		midnight[6] = '20240519000000';
		const c = parsePayload(ascii(midnight.join('$')));
		expect(c.kind).toBe('tcdd');
		if (c.kind !== 'tcdd') return;
		expect(c.ticket.departure).toBe('2024-05-19T00:00');
	});

	it('leaves fields it cannot place in the newer layout unclaimed', () => {
		const c = parsePayload(ascii(modern.join('$')));
		expect(c.kind).toBe('tcdd');
		if (c.kind !== 'tcdd') return;
		// no field in this layout is read as the printed car
		expect(c.ticket.coach).toBe('');
		const raw = c.ticket.unidentified.map((f) => f.raw);
		expect(raw).toContain('AH');
		// claimed fields are not repeated among the unplaced ones
		expect(raw).not.toContain('tcddprod');
		expect(raw).not.toContain('345');
	});

	it('lists every field no other one reads, exactly once', () => {
		// counted from the magic, which the newer layout puts second
		for (const [record, magic, read] of [
			[classic, 0, [0, 4, 5, 6, 11, 12, 13, 15, 16, 18, 19, 20, 26]],
			[modern, 1, [0, 1, 2, 3, 4, 8, 9, 10, 13, 14, 15, 18]]
		] as const) {
			const t = parseTcdd(ascii(record.join('$')));
			expectCoveredOnce(record.length - magic, read, t.unidentified);
			expect(t.unidentified.every((f) => f.unit === 'field' && f.end === f.start + 1)).toBe(true);
		}
	});

	it('keeps an empty or "null" field in the list, as it is', () => {
		const t = parseTcdd(ascii(classic.join('$')));
		expect(t.unidentified.find((f) => f.start === 21)?.raw).toBe('null');
		expect(t.unidentified.find((f) => f.start === 23)?.raw).toBe('0');
		expect(t.unidentified.find((f) => f.start === 24)?.raw).toBe('');
	});

	it('names the stations of the newer layout from the built-in table', async () => {
		const names = await loadTcddStations();
		const c = parsePayload(ascii(modern.join('$')));
		expect(c.kind).toBe('tcdd');
		if (c.kind !== 'tcdd') return;
		expect(tcddStationName(names, c.ticket.originCode)).toBe('ARİFİYE');
		expect(tcddStationName(names, c.ticket.destinationCode)).toBe('KIRKAĞAÇ');
	});

	it('falls back to the raw id for stations it does not know', async () => {
		const names = await loadTcddStations();
		// the older layout numbers stations in a retired 9 digit space
		expect(tcddStationName(names, '999999999')).toBe('Station 999999999');
		expect(tcddStationName(names, '')).toBe('');
		expect(tcddStationName(null, '5')).toBe('Station 5');
	});

	it('rejects a truncated record', () => {
		expect(parsePayload(ascii('TCDD_B$6$3$0$X')).kind).not.toBe('tcdd');
		expect(parsePayload(ascii('$TCDD_B$tcddprod$X')).kind).not.toBe('tcdd');
	});
});

describe('VR tickets (SSB1)', () => {
	it('reads the journey', () => {
		const t = parseSsb1(ssb1());
		expect(t.version).toBe(2);
		expect(t.issuerRics).toBe(10);
		expect(t.departureStation).toBe('AAA');
		expect(t.arrivalStation).toBe('BBB');
		expect(t.departureTime).toBe('14:00');
		expect(t.trainNumber).toBe(42);
		expect(t.coachNumber).toBe(2);
		expect(t.seat).toBe('24');
		expect(t.numAdults).toBe(1);
		expect(t.travelClass).toBe('2');
		expect(t.specimen).toBe(false);
	});

	it('reads the Ä in a station code, which VR writes as 63', () => {
		expect(parseSsb1(ssb1({ arrivalStation: 'QÄZ' })).arrivalStation).toBe('QÄZ');
	});

	it('keeps a day of the year that carries no year without one', () => {
		// day 106 is 16 April, or 15 April in a leap year, and nothing on the
		// ticket says which year it is
		const t = parseSsb1(ssb1({ validFromDay: 106, validUntilDay: 107 }));
		expect(describeYearlessDay(t.validFrom)).toBe('April 16th (April 15th on leap years)');
		expect(describeYearlessDay(t.validUntil)).toBe('April 17th (April 16th on leap years)');
		expect(parseSsb1(ssb1({ validFromDay: 0 })).validFrom).toBeNull();
	});

	it('reads the RCT fields: segments, ticket a of b, type and specimen', () => {
		const t = parseSsb1(
			ssb1({ biSegment: true, numberOfTickets: 43, ticketType: 2, specimen: true, overbooked: true })
		);
		expect(t.biSegment).toBe(true);
		// Appendix B's own example: 43 is ticket 7 of 9
		expect(t.numberOfTickets).toEqual({ index: 7, total: 9 });
		expect(SSB1_TICKET_TYPES[t.ticketType]).toBe('IR');
		expect(t.specimen).toBe(true);
		expect(t.overbooked).toBe(true);
		expect(parseSsb1(ssb1()).numberOfTickets).toBeNull();
	});

	it('reads a frequent traveller or a corporate customer number', () => {
		const individual = parseSsb1(ssb1({ travelerId: 12345678901234 }));
		expect(individual.frequentTravelerId).toBe(12345678901234);
		expect(individual.corporateTravelerId).toBeNull();
		const corporate = parseSsb1(ssb1({ frequentTraveler: false, travelerId: 42 }));
		expect(corporate.corporateTravelerId).toBe(42);
		expect(corporate.frequentTravelerId).toBeNull();
	});

	it('lists every signed bit no field reads, exactly once', () => {
		// the fields, with each station's name bits where it is a name
		const always: [number, number][] = [
			[0, 4], [4, 18], [18, 19], [19, 25], [25, 32], [32, 39], [39, 48], [48, 57],
			[57, 58], [58, 105], [105, 106], [136, 137], [167, 173], [173, 190], [190, 230],
			[230, 236], [236, 246], [246, 253], [253, 259], [259, 260], [260, 302], [302, 306],
			[306, 307]
		];
		for (const [parts, read] of [
			[{}, [...always, [106, 136], [137, 167]]],
			[{ departureUic: 1000001 }, [...always, [106, 126], [137, 167]]]
		] as const) {
			const t = parseSsb1(ssb1(parts));
			expectCoveredOnce(536, read, t.unidentified);
		}
	});

	it('is reached through the format dispatcher', () => {
		expect(parsePayload(ssb1()).kind).toBe('ssb1');
	});
});

describe('Trenitalia tickets', () => {
	it('is titled by its train, or as an open ticket where it names none', () => {
		const title = (train: number) =>
			renderedText(TrenitaliaView, { ticket: parseTrenitalia(trenitalia({ train })) });
		expect(title(1234)).toContain('Train 1234');
		expect(title(0)).toContain('Open ticket');
		expect(title(0)).not.toContain('Train 0');
	});

	/** 67 bytes: an SSB style header over a body of its own design. */
	function trenitalia({
		dayOfYear = 198,
		train = 1234,
		origin = 8306421,
		destination = 8301700,
		slot = 29,
		carta = 0,
		service = 25,
		flag250 = 0,
		coach = 8,
		seatNumber = 4,
		seatLetter = 'D',
		pnr = 'ABCDEF',
		cp = '314159',
		unreserved = 0,
		ticketNumber = 1234567890,
		office = 0,
		terminal = 0
	} = {}) {
		const w = new BitWriter();
		w.int(2, 4).int(83, 14).int(0, 4).int(16, 5); // version, RICS, key id, type 16
		w.padTo(43).int(dayOfYear, 9); // bits 43..52
		w.padTo(77).int(Math.floor(carta / 0x10000), 16).int(carta % 0x10000, 16); // bits 77..109
		w.int(1, 1); // bit 109, set on every ticket seen
		w.padTo(116).int(origin, 24); // bits 116..140
		w.padTo(147).int(destination, 24); // bits 147..171
		w.int(slot, 6); // bits 171..177
		w.padTo(177).int(train, 17); // bits 177..194
		w.padTo(240).int(service, 6); // bits 240..246
		w.int(coach, 4); // bits 246..250
		w.int(flag250, 1); // bit 250
		w.padTo(251).int(seatNumber, 6); // bits 251..257, one spare bit before it
		w.strAlpha(seatLetter, 1); // bits 257..263
		w.padTo(270).strAlpha(pnr, 6); // bits 270..306
		w.padTo(367).strAlpha(cp, 6); // bits 367..403
		w.padTo(408).int(unreserved, 1); // bit 408
		w.padTo(468);
		// the ticket number is 32 bits, so write it in two halves
		w.int(Math.floor(ticketNumber / 0x10000), 16).int(ticketNumber % 0x10000, 16);
		w.int(0, 1).int(office, 16).int(terminal, 10); // bits 500..527
		return w.padTo(67 * 8).bytes(67);
	}

	it('reads the fields that were confirmed against printed tickets', () => {
		const t = parseTrenitalia(trenitalia());
		expect(t.issuerRics).toBe(83);
		expect(t.ticketType).toBe(16);
		expect(t.dayOfYear).toBe(198);
		// no year in the payload, so both readings, which differ by a day
		expect(t.travelDay).toEqual({ common: { month: 7, day: 17 }, leap: { month: 7, day: 16 } });
		expect(t.trainNumber).toBe(1234);
		expect(t.originStation).toBe(8306421);
		expect(t.destinationStation).toBe(8301700);
		expect(t.coach).toBe(8);
		expect(t.seat).toBe('4D');
		expect(t.pnr).toBe('ABCDEF');
		expect(t.cp).toBe('314159');
		// a zero at the end is part of the PNR, not padding
		expect(parseTrenitalia(trenitalia({ pnr: 'XY1200' })).pnr).toBe('XY1200');
		expect(t.ticketNumber).toBe(1234567890);
	});

	it('gives the travel day without a year', () => {
		const day = (dayOfYear: number) =>
			describeYearlessDay(parseTrenitalia(trenitalia({ dayOfYear })).travelDay);
		// before 1 March a leap year changes nothing
		expect(day(46)).toBe('February 15th');
		// day 60 is 29 February in a leap year and 1 March otherwise
		expect(day(60)).toBe('March 1st (February 29th on leap years)');
		expect(day(198)).toBe('July 17th (July 16th on leap years)');
		// day 366 only exists in a leap year
		expect(day(366)).toBe('December 31st');
		// the ordinals that do not end in th, and the teens that do
		expect(day(2)).toBe('January 2nd');
		expect(day(3)).toBe('January 3rd');
		expect(day(11)).toBe('January 11th');
		expect(day(12)).toBe('January 12th');
		expect(day(13)).toBe('January 13th');
		expect(day(21)).toBe('January 21st');
		expect(day(22)).toBe('January 22nd');
		expect(day(23)).toBe('January 23rd');
		expect(day(31)).toBe('January 31st');
		expect(parseTrenitalia(trenitalia({ dayOfYear: 0 })).travelDay).toBeNull();
	});

	it('reads station codes above 23 bits, for trains that leave Italy', () => {
		// Paris Gare de Lyon is 8727100, which does not fit in 23 bits
		const t = parseTrenitalia(trenitalia({ destination: 8727100 }));
		expect(t.destinationStation).toBe(8727100);
	});

	it('shows no station where the field holds no UIC code', () => {
		const t = parseTrenitalia(trenitalia({ origin: 0, destination: 42 }));
		expect(t.originStation).toBeNull();
		expect(t.destinationStation).toBeNull();
	});

	it('reads the time as a half hour slot', () => {
		// slot 29 is the 29th half hour of the day
		expect(parseTrenitalia(trenitalia()).timeWindow).toEqual({
			from: '14:00',
			to: '14:29'
		});
		expect(parseTrenitalia(trenitalia({ slot: 1 })).timeWindow).toEqual({
			from: '00:00',
			to: '00:29'
		});
		expect(parseTrenitalia(trenitalia({ slot: 48 })).timeWindow).toEqual({
			from: '23:30',
			to: '23:59'
		});
		expect(parseTrenitalia(trenitalia({ slot: 0 })).timeWindow).toBeNull();
	});

	it('reads the CartaFRECCIA number where the booking carries one', () => {
		expect(parseTrenitalia(trenitalia()).cartaFreccia).toBeNull();
		expect(parseTrenitalia(trenitalia({ carta: 123456789 })).cartaFreccia).toBe(
			123456789
		);
	});

	it('keeps the raw service code', () => {
		expect(parseTrenitalia(trenitalia()).serviceCode).toBe(25);
		expect(parseTrenitalia(trenitalia({ service: 0 })).serviceCode).toBeNull();
	});

	it('reads a place only where the service code has seats', () => {
		for (const [service, flag250] of [
			[34, 1],
			[27, 0]
		]) {
			const t = parseTrenitalia(
				trenitalia({ service, flag250, coach: 7, seatNumber: 40, seatLetter: '3' })
			);
			expect(t.coach).toBe(0);
			expect(t.seat).toBe('');
			expect(t.pnr).toBe('ABCDEF');
		}
	});

	it('marks a ticket with no reservation as unreserved', () => {
		expect(parseTrenitalia(trenitalia()).unreserved).toBe(false);
		const t = parseTrenitalia(
			trenitalia({ service: 0, pnr: '000000', cp: '000000', unreserved: 1 }),
		);
		expect(t.unreserved).toBe(true);
		expect(t.pnr).toBe('');
		expect(t.cp).toBe('');
	});

	it('reads the sales point of a counter ticket', () => {
		expect(parseTrenitalia(trenitalia()).salesPoint).toBeNull();
		expect(
			parseTrenitalia(trenitalia({ office: 12345, terminal: 678 })).salesPoint
		).toEqual({ office: 12345, terminal: 678 });
		// the largest values the widths hold, so neither spills into the other
		expect(
			parseTrenitalia(trenitalia({ office: 0xffff, terminal: 0x3ff })).salesPoint
		).toEqual({ office: 0xffff, terminal: 0x3ff });
	});

	it('lists every bit no field reads, exactly once', () => {
		// the ranges the parser reads, by field, and the coach and seat it
		// reads only where the service code has seats
		const always: [number, number][] = [
			[0, 4], [4, 18], [22, 27], [43, 52], [77, 109], [116, 140], [147, 171],
			[171, 177], [177, 194], [240, 246], [270, 306], [367, 403], [408, 409],
			[468, 500], [501, 517], [517, 527]
		];
		const place: [number, number][] = [[246, 250], [251, 263]];
		for (const [service, read] of [
			[25, [...always, ...place]],
			[34, always]
		] as const) {
			const t = parseTrenitalia(trenitalia({ service }));
			expectCoveredOnce(67 * 8, read, t.unidentified);
		}
	});

	it('shows the unidentified bits as they are', () => {
		const t = parseTrenitalia(trenitalia());
		const flag = t.unidentified.find((f) => f.start === 109)!;
		expect(flag.raw).toBe('1');
		expect(flag.value).toBe(1);
		// too wide for a number, so only the bits
		expect(t.unidentified.find((f) => f.start === 412)!.value).toBeNull();
	});

	it('stores the seat number as an integer, not as digits', () => {
		// seat 21D is one 6 bit value plus a letter, which a character based
		// reading would render as "LD"
		const t = parseTrenitalia(trenitalia({ seatNumber: 21, seatLetter: 'D' }));
		expect(t.seat).toBe('21D');
	});

	it('leaves reservation fields empty on a regional ticket', () => {
		const t = parseTrenitalia(
			trenitalia({ coach: 0, seatNumber: 0, seatLetter: '0', pnr: '000000', train: 55555 }),
		);
		expect(t.coach).toBe(0);
		expect(t.seat).toBe('');
		expect(t.pnr).toBe('');
		expect(t.trainNumber).toBe(55555);
	});

	it('is reached through the format dispatcher', () => {
		expect(parsePayload(trenitalia()).kind).toBe('trenitalia');
	});
});
