// SPDX-FileCopyrightText: 2026 ave
// SPDX-License-Identifier: MIT OR EUPL-1.2

/** The wallet mapping for SSB1 tickets, as VR issues them. */
import type { Ssb1Ticket } from '../../tickets/ssb/ssb1.ts';
import { uicStationName } from '../../tickets/stations.ts';
import { ricsName } from '../../tickets/uic/rics.ts';
import { describeYearlessDay, timeOfDay } from '../../tickets/dates.ts';
import { fullName, ricsOperator, type TripField, type TripSummary, type Tables } from '../summary.ts';

const CLASSES: Record<string, string> = { '1': '1st class', '2': '2nd class' };

/**
 * An SSB1 ticket as a pass.
 *
 * The departure time is a half hour slot rather than the train's time, so the
 * pass departs on the date and the slot goes on the back as the window it is:
 * a pass saying 10:30 for a train that leaves at 10:42 would be wrong in a
 * way the ticket is not. The days carry no year, so the pass carries no date
 * at all: the days go on the back in words, and there is no departure or
 * validity for a relevant date or an expiry to be built from, since a guessed
 * year puts a ticket from last spring on the lock screen next spring. A
 * station is a UIC code or a name as written; a code is named from the UIC
 * table where it can be.
 */
export function ssb1Trip(ticket: Ssb1Ticket, tables: Tables): TripSummary | null {
	const station = (value: string) => {
		if (!value) return undefined;
		return /^\d+$/.test(value) ? (uicStationName(tables.stations, value) ?? value) : value;
	};

	const details: TripField[] = [];
	const from = describeYearlessDay(ticket.validFrom);
	const until = describeYearlessDay(ticket.validUntil);
	if (from) details.push({ label: ticket.trainNumber ? 'Travel day' : 'Valid from', value: from });
	if (until && until !== from) details.push({ label: 'Valid until', value: until });
	if (ticket.departureTime) {
		const [h, m] = ticket.departureTime.split(':').map(Number);
		const end = timeOfDay(h * 60 + m + 29);
		details.push({ label: 'Departs', value: `between ${ticket.departureTime} and ${end}` });
	}
	const travellers = fullName(
		ticket.numAdults ? `${ticket.numAdults} adult${ticket.numAdults === 1 ? '' : 's'}` : null,
		ticket.numChildren ? `${ticket.numChildren} child${ticket.numChildren === 1 ? '' : 'ren'}` : null
	);
	if (travellers) details.push({ label: 'Travellers', value: travellers });
	if (ticket.returnIncluded) details.push({ label: 'Return', value: 'included' });
	if (ticket.reservationReference) {
		details.push({ label: 'Reservation', value: String(ticket.reservationReference) });
	}
	if (ticket.specimen) {
		details.push({ label: 'Specimen', value: 'sample ticket, not valid for travel' });
	}

	const origin = station(ticket.departureStation);
	const destination = station(ticket.arrivalStation);
	if (!origin && !destination && !from) return null;

	return {
		shape: origin && destination ? 'journey' : 'period',
		issuer: ricsName(ticket.issuerRics, tables.issuerNames) ?? `RICS ${ticket.issuerRics}`,
		operator: ricsOperator(ticket.issuerRics),
		from: origin,
		to: destination,
		train: ticket.trainNumber ? String(ticket.trainNumber) : undefined,
		coach: ticket.coachNumber ? String(ticket.coachNumber) : undefined,
		seat: ticket.seat || undefined,
		travelClass: ticket.travelClass ? (CLASSES[ticket.travelClass] ?? ticket.travelClass) : undefined,
		reference: ticket.pnr || undefined,
		details
	};
}
