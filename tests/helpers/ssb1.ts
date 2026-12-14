// SPDX-FileCopyrightText: 2026 ave
// SPDX-License-Identifier: MIT OR EUPL-1.2

/** Synthetic SSB1 tickets, as VR issues them, from invented values. */
import { BitWriter } from './build.ts';

/** 107 bytes, bit-packed, with no separate signature block. */
export function buildSsb1({
	rics = 10,
	adults = 1,
	children = 0,
	validFromDay = 106,
	validUntilDay = 106,
	departureStation = 'AAA',
	arrivalStation = 'BBB',
	departureUic = null as number | null,
	departureSlot = 29,
	train = 42,
	reservation = 100000000001,
	travelClass = '2',
	coach = 2,
	seatNumber = 24,
	pnr = '000006',
	biSegment = false,
	numberOfTickets = 0,
	frequentTraveler = true,
	travelerId = 0,
	overbooked = false,
	ticketType = 0,
	specimen = false
} = {}) {
	const w = new BitWriter();
	w.int(2, 4).int(rics, 14);
	w.bool(biSegment); // RCT type indicator
	w.int(numberOfTickets, 6); // ticket a of b, packed
	w.int(adults, 7).int(children, 7);
	w.int(validFromDay, 9).int(validUntilDay, 9);
	w.bool(frequentTraveler); // individual, or corporate, id follows
	w.int(Math.floor(travelerId / 2 ** 24), 23).int(travelerId % 2 ** 24, 24);
	// the departure station is a name, or a number where one is given
	if (departureUic === null) w.bool(false).strAlpha(departureStation, 5); // bits 106..136
	else w.bool(true).int(departureUic, 20).padTo(136);
	w.bool(false);
	w.strAlpha(arrivalStation, 5); // bits 137..167
	w.int(departureSlot, 6);
	w.int(train, 17);
	// reservation reference is 40 bits, beyond a safe integer shift
	const reservationBits = reservation.toString(2).padStart(40, '0');
	for (const bit of reservationBits) w.int(Number(bit), 1);
	w.strAlpha(travelClass, 1);
	w.int(coach, 10);
	w.int(seatNumber, 7);
	w.strAlpha('', 1);
	w.bool(overbooked);
	w.strAlpha(pnr, 7); // bits 260..302
	w.int(ticketType, 4);
	w.bool(!specimen); // 1 is an operational ticket
	return w.padTo(107 * 8).bytes(107);
}
