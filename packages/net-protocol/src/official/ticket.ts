import { MAX_NICK_LENGTH, MAX_TICKET_LENGTH } from '../limits.js';
import { parseRankedId } from '../parse/ranked.js';
import { parseRelayId } from '../parse/room.js';
import { asTimestamp, parseLine } from '../parse/text.js';
import type { AccountId, RankedStanding } from '../ranked.js';
import { asCount, asInteger, asOneOf, asRecord, keysOf } from '../untrusted.js';

/** Bumped with any change to the payload; a relay refuses every other version. */
export const TICKET_VERSION = 4;
/** A player asks for one right before entering the relay or a ranked room. */
export const TICKET_LIFETIME_MS = 2 * 60_000;

/** The account a ticket proves, by the name it has. */
export type TicketAccount = Pick<RankedStanding, 'account' | 'name'>;

/**
 * What a ticket says: `<payload>.<signature>`, both base64url, the payload this object as JSON and the
 * signature the server's Ed25519 one over the payload's text as it stands there.
 */
interface TicketBase {
  readonly v: typeof TICKET_VERSION;
  readonly account: AccountId;
  readonly name: string;
  /** The one relay that may take it. */
  readonly relay: string;
  /** When it ends on the server's clock, in Unix epoch ms. */
  readonly exp: number;
  /** Told apart by this, a ticket is spent once. */
  readonly nonce: string;
}

/** Lets its player onto the relay. */
export interface EntryTicket extends TicketBase {
  readonly for: 'entry';
}

/** Lets its player into one ranked room, where the standing is shown. An account kept from ranked games gets
 *  none, so it is never taken for the other kind. */
export interface RankedTicket extends TicketBase, RankedStanding {
  readonly for: 'ranked';
}

export type OfficialTicket = EntryTicket | RankedTicket;
export type TicketUse = OfficialTicket['for'];
const TICKET_USES = keysOf<TicketUse>({ entry: true, ranked: true });

const TICKET = /^([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)$/;

/** The two halves of a ticket's text, null for text that is none. */
export function splitTicket(ticket: string): { readonly payload: string; readonly signature: string } | null {
  const [, payload, signature] = (ticket.length <= MAX_TICKET_LENGTH && TICKET.exec(ticket)) || [];
  return payload === undefined || signature === undefined ? null : { payload, signature };
}

/** Reads the payload's JSON. Check the signature first. */
export function parseTicketPayload(value: unknown): OfficialTicket {
  const at = 'ticket';
  const raw = asRecord(value, at);
  if (raw.v !== TICKET_VERSION) throw new Error(`${at}.v: unsupported version`);
  const base = {
    v: TICKET_VERSION,
    account: parseRankedId(raw.account, `${at}.account`),
    name: parseLine(raw.name, `${at}.name`, MAX_NICK_LENGTH),
    relay: parseRelayId(raw.relay, `${at}.relay`),
    exp: asTimestamp(raw.exp, `${at}.exp`),
    nonce: parseRankedId(raw.nonce, `${at}.nonce`),
  } as const;
  const use = asOneOf(raw.for, TICKET_USES, `${at}.for`);
  if (use === 'entry') return { ...base, for: use };
  return {
    ...base,
    for: use,
    rating: asInteger(raw.rating, `${at}.rating`),
    games: asCount(raw.games, `${at}.games`),
    won: asCount(raw.won, `${at}.won`),
    lost: asCount(raw.lost, `${at}.lost`),
  };
}

/** The standing a ticket brings into a room. */
export function ticketStanding(ticket: RankedTicket): RankedStanding {
  const { account, name, rating, games, won, lost } = ticket;
  return { account, name, rating, games, won, lost };
}
