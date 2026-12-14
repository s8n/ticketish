// SPDX-FileCopyrightText: 2026 ave
// SPDX-License-Identifier: MIT OR EUPL-1.2

/** The wallet mapping for Renfe tickets. */
import type { RenfeTicket } from '../../tickets/renfe/renfe.ts';
import { renfeStationName } from '../../tickets/renfe/stations.ts';
import { ricsName } from '../../tickets/uic/rics.ts';
import type { OperatorCode } from '../colors.ts';
import type { TripField, TripSummary, Tables } from '../summary.ts';

/**
 * The issuer, by the UIC company code ADIF's Network Statement 2026 puts in
 * the long form (section 7.3.2.5), so it is read against the register like
 * any other company code: 1071 is Renfe Operadora, and a code another
 * operator issues under names that operator, in its colours where
 * `colors.ts` has them. The short form is Renfe's own block and carries no
 * code, so it has no operator and its issuer is Renfe.
 */
function issuerCode(companyCode: string | undefined): OperatorCode | undefined {
	const code = Number(companyCode);
	return Number.isInteger(code) && code > 0 ? { scheme: 'rics', code } : undefined;
}

/**
 * A Renfe ticket as a pass.
 *
 * Every Renfe barcode is a seat on a named train on a date, so this is always
 * a journey. The short form carries the stations, the train and the seat but
 * no departure time, so its pass has a date where the long form's has a date
 * and time.
 *
 * The times are Spanish local and the barcode never says so, which is the
 * usual case here, so no offset goes on the pass and the wall clock travels as
 * written.
 */
export function renfeTrip(ticket: RenfeTicket, tables: Tables): TripSummary | null {
	const departure = ticket.departureTime
		? `${ticket.departureDate}T${ticket.departureTime}`
		: ticket.departureDate;

	const from = renfeStationName(tables.renfeStations, ticket.originCode);
	const to = renfeStationName(tables.renfeStations, ticket.destinationCode);
	const operator = issuerCode(ticket.companyCode);

	const details: TripField[] = [];
	if (ticket.combinadoCercanias) {
		details.push({ label: 'Combinado Cercanías', value: ticket.combinadoCercanias });
	}
	if (ticket.variant === 'qr') {
		details.push({
			label: 'Barcode',
			value: 'the short Renfe form, which carries no departure time'
		});
	}

	return {
		shape: 'journey',
		issuer: operator
			? (ricsName(operator.code, tables.issuerNames) ?? `UIC ${operator.code}`)
			: 'Renfe',
		operator,
		// a code with no name is shown as a code, the way the ticket view shows
		// it: a pass an inspector reads should not guess at a station
		from: from ?? (ticket.originCode ? `Station ${ticket.originCode}` : undefined),
		to: to ?? (ticket.destinationCode ? `Station ${ticket.destinationCode}` : undefined),
		departure,
		train: ticket.trainNumber,
		coach: ticket.coach || undefined,
		seat: ticket.seat || undefined,
		ticketId: ticket.ticketNumber,
		reference: ticket.bookingReference || undefined,
		details
	};
}
