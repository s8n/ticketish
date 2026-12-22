// SPDX-FileCopyrightText: 2026 ave
// SPDX-License-Identifier: MIT OR EUPL-1.2

/**
 * What the card needs to know about each container kind: what to call the
 * format, who issued the ticket, and which component draws it.
 *
 * One entry per kind keeps the three together, so a format cannot be updated
 * in two of them and missed in the third, the way `records/index.ts` does for
 * the records inside an envelope.
 *
 * The map is typed over every kind in `TicketContainer`, so a new format is a
 * compile error here until it is named.
 */
import type { Component } from 'svelte';
import type { PkpassInfo, TicketContainer } from '../tickets/types.ts';
import { ricsLabel, ricsName, type IssuerTables } from '../tickets/uic/rics.ts';
import { novaOrgLabel, type NovaOrgTable } from '../tickets/swisspass/orgs.ts';
import { vdvOrgName } from '../tickets/vdv/orgs.ts';
import { airlineName, type AirlineTable } from '../tickets/bcbp/codes.ts';
import { bobParticipantLabel } from '../tickets/bob/participants.ts';
import Rsp6View from './Rsp6View.svelte';
import SwissPassView from './SwissPassView.svelte';
import VdvView from './VdvView.svelte';
import SsbView from './SsbView.svelte';
import RenfeView from './RenfeView.svelte';
import TcddView from './TcddView.svelte';
import Ssb1View from './Ssb1View.svelte';
import TrenitaliaView from './TrenitaliaView.svelte';
import EavView from './EavView.svelte';
import ElbView from './ElbView.svelte';
import MavView from './MavView.svelte';
import ViaRailView from './ViaRailView.svelte';
import BcbpView from './BcbpView.svelte';
import HzppView from './HzppView.svelte';
import CdLegacyView from './CdLegacyView.svelte';
import NsbView from './NsbView.svelte';
import UzView from './UzView.svelte';
import SncfETicketView from './SncfETicketView.svelte';
import SncfTerView from './SncfTerView.svelte';
import SncfCardView from './SncfCardView.svelte';
import BobView from './BobView.svelte';
import EauView from './EauView.svelte';
import { elbIssuer } from '../tickets/elb/elb.ts';

type Kind = TicketContainer['kind'];
type Of<K extends Kind> = Extract<TicketContainer, { kind: K }>;

/** What an issuer name may need beyond the container itself. */
export interface IssuerContext {
	/** VDV organisation table; null until it loads, so the code shows first. */
	vdvOrgs: Record<string, string> | null;
	/** The company code tables; null until they load, so the code shows first. */
	issuerNames?: IssuerTables | null;
	/** Swiss organisation numbers, for the formats that name an issuer by one. */
	novaOrgs?: NovaOrgTable | null;
	/** IATA airline designators; null until they load, so the code shows first. */
	airlines?: AirlineTable | null;
	/** Apple Wallet metadata from the file the payload came out of. */
	passInfo?: PkpassInfo;
}

interface ContainerEntry<K extends Kind> {
	/** The format, as the header chip and the tab name it. */
	label: (c: Of<K>) => string;
	/** Who issued the ticket, or null when the format does not say. */
	issuer?: (c: Of<K>, ctx: IssuerContext) => string | null;
	/**
	 * Set where the issuer is named by company code, so the card knows to
	 * fetch the tables. They are large, and a format that spells its issuer
	 * out has no use for them.
	 */
	needsIssuerNames?: boolean;
	/** The same for the Swiss organisation numbers. */
	needsNovaOrgs?: boolean;
	/** The same for the airline designators. */
	needsAirlines?: boolean;
	/**
	 * Facts about the envelope rather than the ticket, such as which key
	 * signed it, shown as chips in the card header beside the format.
	 */
	chips?: (c: Of<K>) => string[];
	/**
	 * The component that draws this container's data, with its props. Absent
	 * for the envelope formats, whose records each get their own view, and for
	 * the two that the card renders inline because they have no data to lay
	 * out. Built with `draw`, so the props are checked against the component.
	 */
	render?: (c: Of<K>) => Drawn;
}

/** A view and the props it is drawn with, checked against each other. */
export interface Drawn {
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	view: Component<any>;
	props: Record<string, unknown>;
}

/**
 * Pair a view with its props. The props are not used to infer the view's
 * prop type, so a misnamed or mistyped prop is an error here rather than an
 * undefined inside the view.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function draw<P extends Record<string, any>>(view: Component<P>, props: NoInfer<P>): Drawn {
	return { view, props };
}

const containers: { [K in Kind]: ContainerEntry<K> } = {
	uic9183: {
		label: (c) => `UIC 918.3 v${c.envelope.envelopeVersion}`,
		issuer: (c, { issuerNames }) => ricsLabel(c.envelope.issuerRics || null, issuerNames) ?? 'Unknown issuer',
		needsIssuerNames: true,
		chips: (c) => (c.envelope.keyId ? [`key ${c.envelope.keyId}`] : [])
	},
	dosipas: {
		label: (c) => `DOSIPAS U${c.envelope.headerVersion}`,
		issuer: (c, { issuerNames }) => {
			const sp = c.envelope.securityProvider;
			return ricsName(sp, issuerNames) ?? (sp !== null ? `Provider ${sp}` : 'Unknown issuer');
		},
		needsIssuerNames: true,
		chips: ({ envelope }) => [
			...(envelope.keyId !== null ? [`key ${envelope.keyId}`] : []),
			// counted from the timestamp in the dynamic data the issuer's app writes
			...(envelope.validityDuration
				? [`barcode valid ${envelope.validityDuration} s from its timestamp`]
				: [])
		]
	},
	rsp6: {
		label: (c) => (c.ticket.ticketType === '08' ? 'RSP6 railcard' : 'RSP6'),
		issuer: (c) => `National Rail (issuer ${c.ticket.issuerId})`,
		render: (c) => draw(Rsp6View, { ticket: c.ticket })
	},
	swisspass: {
		label: () => 'SwissPass / NOVA',
		issuer: (c, { issuerNames, novaOrgs }) => {
			const keyRics = c.ticket.keyMeta?.rics;
			const org = c.ticket.ticketData.sale?.issuingOrg;
			// The NOVA org is who sold the ticket; the key's RICS is whoever
			// signed it, which on a Swiss ticket is often the association that
			// runs NOVA rather than the operator. Sold beats signed here, and
			// it is the order the pass colour already picks its operator in.
			return (
				novaOrgLabel(novaOrgs ?? null, org) ??
				ricsLabel(keyRics, issuerNames) ??
				'SwissPass'
			);
		},
		needsIssuerNames: true,
		needsNovaOrgs: true,
		render: (c) => draw(SwissPassView, { ticket: c.ticket })
	},
	vdv: {
		label: () => 'VDV-KA',
		issuer: (c, { vdvOrgs }) => {
			const t = c.barcode.tickets[0];
			if (!t) return 'VDV ticket';
			// vdvOrgs is null until the table loads, so this shows the numeric id
			// first and fills the name in, the way it did before any table existed
			return vdvOrgName(vdvOrgs, t.productOrgId) ?? `VDV org ${t.productOrgId}`;
		},
		render: (c) => draw(VdvView, { barcode: c.barcode })
	},
	ssb: {
		label: (c) => `SSB v${c.envelope.version}`,
		issuer: (c, { issuerNames }) => ricsLabel(c.envelope.issuerRics, issuerNames) ?? 'SSB',
		needsIssuerNames: true,
		render: (c) => draw(SsbView, { envelope: c.envelope })
	},
	ssb1: {
		label: (c) => `SSB1 v${c.ticket.version}`,
		issuer: (c, { issuerNames }) => ricsLabel(c.ticket.issuerRics, issuerNames) ?? 'SSB1',
		needsIssuerNames: true,
		render: (c) => draw(Ssb1View, { ticket: c.ticket })
	},
	renfe: {
		label: () => 'Renfe',
		// the short form is Renfe's own block and names no issuer
		issuer: (c, { issuerNames }) => ricsLabel(c.ticket.companyCode, issuerNames) ?? 'Renfe',
		needsIssuerNames: true,
		render: (c) => draw(RenfeView, { ticket: c.ticket })
	},
	tcdd: {
		label: () => 'TCDD',
		issuer: () => 'TCDD Taşımacılık',
		render: (c) => draw(TcddView, { ticket: c.ticket })
	},
	trenitalia: {
		label: () => 'Trenitalia',
		issuer: () => 'Trenitalia',
		render: (c) => draw(TrenitaliaView, { ticket: c.ticket })
	},
	eav: {
		label: () => 'EAV',
		issuer: () => 'EAV / UNICO Campania',
		render: (c) => draw(EavView, { ticket: c.ticket })
	},
	mav: {
		label: (c) => `MÁV v${c.ticket.version}`,
		issuer: (c, { issuerNames }) => ricsLabel(c.ticket.issuerRics, issuerNames) ?? 'MÁV',
		needsIssuerNames: true,
		render: (c) => draw(MavView, { ticket: c.ticket })
	},
	viarail: {
		label: () => 'VIA Rail',
		issuer: () => 'VIA Rail Canada',
		render: (c) => draw(ViaRailView, { ticket: c.ticket })
	},
	bcbp: {
		label: (c) => (c.ticket.version === null ? 'IATA BCBP' : `IATA BCBP v${c.ticket.version}`),
		// The airline flying the first leg, which is the one whose flight number
		// is printed on the pass and the one the passenger is dealing with.
		// Item 21 is a different question: the standard defines it as whoever
		// wrote the airline-use field, so on interline stock it names a carrier
		// the passenger never sees. That one gets a row of its own in the view,
		// and only stands in here if the record somehow carries no leg.
		issuer: (c, { airlines }) => {
			const leg = c.ticket.legs[0];
			const code = leg?.operatingCarrier || c.ticket.issuerDesignator;
			if (!code) return 'Boarding pass';
			// Asked as of the flight rather than as of today, since IATA
			// reassigns designators and an old pass belongs to the old holder.
			// A pass with no issuing date has no flight year, and is asked
			// with no date, which answers with the current holder.
			// The table loads on demand, so this reads "Airline BA" until it
			// arrives and for the designators it does not cover.
			return (
				airlineName(airlines ?? null, code, leg?.flightDate ?? null) ?? `Airline ${code}`
			);
		},
		needsAirlines: true,
		render: (c) => draw(BcbpView, { ticket: c.ticket })
	},
	hzpp: {
		label: (c) => (c.ticket.encrypted ? 'HŽPP (encrypted)' : 'HŽPP'),
		issuer: () => 'HŽPP',
		render: (c) => draw(HzppView, { ticket: c.ticket })
	},
	'cd-legacy': {
		label: () => 'ČD #CD01',
		issuer: () => 'České dráhy',
		render: (c) => draw(CdLegacyView, { ticket: c.ticket })
	},
	nsb: {
		label: () => 'NSB',
		issuer: () => 'NSB / Vy',
		render: (c) => draw(NsbView, { ticket: c.ticket })
	},
	bob: {
		label: () => 'BoB',
		// BoB is the Swedish standard rather than one operator's format, and the
		// participant id is all a ticket says about who issued it. The bundled
		// register names most ids; one it has not heard of shows as its number,
		// since ids are allocated as participants join.
		issuer: (c) => bobParticipantLabel(c.ticket.issuer.issuerId),
		render: (c) => draw(BobView, { ticket: c.ticket })
	},
	uz: {
		label: () => 'UZ boarding document',
		issuer: () => 'Укрзалізниця (UZ)',
		render: (c) => draw(UzView, { ticket: c.ticket })
	},
	'sncf-eticket': {
		label: () => 'SNCF e-billet',
		issuer: () => 'SNCF',
		render: (c) => draw(SncfETicketView, { ticket: c.ticket })
	},
	'sncf-ter': {
		label: () => 'SNCF TER',
		// 0087 was the whole of SNCF's before it was split up, and the register
		// now has the infrastructure manager under it, which sells no tickets
		issuer: (c, { issuerNames }) =>
			c.ticket.issuerRics === 87 ? 'SNCF' : (ricsLabel(c.ticket.issuerRics, issuerNames) ?? 'SNCF'),
		needsIssuerNames: true,
		render: (c) => draw(SncfTerView, { ticket: c.ticket })
	},
	'sncf-card': {
		label: () => 'SNCF card',
		issuer: () => 'SNCF',
		render: (c) => draw(SncfCardView, { card: c.card })
	},
	elb: {
		label: () => 'ELB (Element List Barcode)',
		// ELB is not one operator's format; the ticket code says who issued it
		issuer: (c) => elbIssuer(c.ticket.ticketCode),
		render: (c) => draw(ElbView, { ticket: c.ticket })
	},
	'kbv-eau': {
		label: () => 'KBV eAU (Muster 1)',
		// The practice that issued it, by the only name the barcode has for it.
		// The one printed in the stamp beside the symbol is not in the data, and
		// an entry without an issuer at all reads as an unrecognised payload.
		issuer: (c) =>
			c.certificate.bsnr ? `Practice ${c.certificate.bsnr}` : 'Medical practice',
		render: (c) => draw(EauView, { certificate: c.certificate })
	},
	text: {
		label: () => 'Plain text',
		issuer: (_c, { passInfo }) => passInfo?.organizationName || null
	},
	unknown: {
		label: () => 'Unknown'
	}
};

/**
 * The entry for a container. Each entry is checked against its own kind where
 * it is written, which is where a mistake would be made; looking one up by a
 * kind the compiler knows only as the whole union needs this cast to call
 * through, and the map being keyed by that same union is what makes it safe.
 */
export function containerInfo(container: TicketContainer): ContainerEntry<Kind> {
	return containers[container.kind] as ContainerEntry<Kind>;
}
