import { MAX_NICK_LENGTH, MAX_TICKET_LENGTH } from '../limits.js';
import { parseRankedId } from '../parse/ranked.js';
import { parseRelayId } from '../parse/room.js';
import { asTimestamp, parseLine } from '../parse/text.js';
import type { AccountId, RankedStanding } from '../ranked.js';
import { asCount, asInteger, asRecord } from '../untrusted.js';

/** Bumped with any change to the payload; a relay refuses every other version. */
export const TICKET_VERSION = 1;
/** A player asks for one right before entering a room. */
export const TICKET_LIFETIME_MS = 2 * 60_000;

/**
 * What a ticket says: `<payload>.<signature>`, both base64url, the payload this object as JSON and the
 * signature the server's Ed25519 one over the payload's text as it stands there.
 */
export interface OfficialTicket {
  readonly v: typeof TICKET_VERSION;
  readonly account: AccountId;
  readonly name: string;
  readonly rating: number;
  readonly games: number;
  readonly won: number;
  readonly lost: number;
  readonly exits: number;
  /** The one relay that may take it. */
  readonly relay: string;
  readonly season: number;
  /** When it ends on the server's clock, in Unix epoch ms. */
  readonly exp: number;
  /** Told apart by this, a ticket is spent once. */
  readonly nonce: string;
}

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
  return {
    v: TICKET_VERSION,
    account: parseRankedId(raw.account, `${at}.account`),
    name: parseLine(raw.name, `${at}.name`, MAX_NICK_LENGTH),
    rating: asInteger(raw.rating, `${at}.rating`),
    games: asCount(raw.games, `${at}.games`),
    won: asCount(raw.won, `${at}.won`),
    lost: asCount(raw.lost, `${at}.lost`),
    exits: asCount(raw.exits, `${at}.exits`),
    relay: parseRelayId(raw.relay, `${at}.relay`),
    season: asCount(raw.season, `${at}.season`),
    exp: asTimestamp(raw.exp, `${at}.exp`),
    nonce: parseRankedId(raw.nonce, `${at}.nonce`),
  };
}

/** The standing a ticket brings into a room. */
export function ticketStanding(ticket: OfficialTicket): RankedStanding {
  const { account, name, rating, games, won, lost, exits } = ticket;
  return { account, name, rating, games, won, lost, earlyExits: exits };
}
