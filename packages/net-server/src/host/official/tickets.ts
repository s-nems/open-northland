import { createPublicKey, type KeyObject, verify } from 'node:crypto';
import {
  type AccountStanding,
  type OfficialTicket,
  parseTicketPayload,
  splitTicket,
  type TicketAccount,
  type TicketUse,
  ticketStanding,
} from '@open-northland/net-protocol';
import type { TicketRefusal } from '../../relay/official-host.js';

/** Checks the proofs players bring of their accounts, without asking the server that signed them. */
export class Tickets {
  private key: KeyObject | null = null;
  /** As the server told it last; undefined before the first time. */
  private keyText: string | null | undefined;
  /** The nonces taken, until their tickets run out. */
  private readonly spent = new Map<string, number>();

  constructor(
    private readonly relay: string,
    /** The accounts server's clock, in Unix epoch milliseconds. */
    private readonly serverNow: () => number,
  ) {}

  /** The server's key: the raw Ed25519 one, in base64url, or null while it has no accounts to prove. */
  learnKey(text: string | null): void {
    if (text === this.keyText) return;
    this.key =
      text === null ? null : createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x: text }, format: 'jwk' });
    this.keyText = text;
  }

  /** Whether the server gives tickets; null before it was first heard. */
  get given(): boolean | null {
    return this.keyText === undefined ? null : this.keyText !== null;
  }

  /** Whose account a ticket for coming to the relay proves, which spends it, or why it proves none. */
  takeEntry(ticket: string): TicketAccount | TicketRefusal {
    const payload = this.spend(ticket, 'entry');
    return 'code' in payload ? payload : { account: payload.account, name: payload.name };
  }

  /** The same of a ticket for a ranked room, with the account's standing. */
  takeRanked(ticket: string): AccountStanding | TicketRefusal {
    const payload = this.spend(ticket, 'ranked');
    return 'code' in payload ? payload : ticketStanding(payload);
  }

  private spend<Use extends TicketUse>(
    ticket: string,
    use: Use,
  ): Extract<OfficialTicket, { readonly for: Use }> | TicketRefusal {
    const payload = this.signedPayload(ticket);
    if (payload === null || payload.relay !== this.relay || !isFor(payload, use))
      return { code: 'ticketInvalid' };
    const now = this.serverNow();
    for (const [nonce, exp] of this.spent) if (exp <= now) this.spent.delete(nonce);
    if (payload.exp <= now) return { code: 'ticketExpired' };
    if (this.spent.has(payload.nonce)) return { code: 'ticketUsed' };
    this.spent.set(payload.nonce, payload.exp);
    return payload;
  }

  private signedPayload(ticket: string): OfficialTicket | null {
    const halves = splitTicket(ticket);
    if (halves === null || this.key === null) return null;
    const { payload, signature } = halves;
    if (!verify(null, Buffer.from(payload), this.key, Buffer.from(signature, 'base64url'))) return null;
    try {
      return parseTicketPayload(JSON.parse(Buffer.from(payload, 'base64url').toString()));
    } catch {
      return null;
    }
  }
}

function isFor<Use extends TicketUse>(
  ticket: OfficialTicket,
  use: Use,
): ticket is Extract<OfficialTicket, { readonly for: Use }> {
  return ticket.for === use;
}
