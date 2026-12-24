import { createPublicKey, type KeyObject, verify } from 'node:crypto';
import {
  type OfficialTicket,
  parseTicketPayload,
  type RankedStanding,
  type RelayReason,
  splitTicket,
  ticketStanding,
} from '@open-northland/net-protocol';

/** Checks the proofs players bring of their accounts, without asking the server that signed them. */
export class Tickets {
  private key: KeyObject | null = null;
  private keyText = '';
  /** The nonces taken, until their tickets run out. */
  private readonly spent = new Map<string, number>();

  constructor(
    private readonly relay: string,
    /** The accounts server's clock, in Unix epoch milliseconds. */
    private readonly serverNow: () => number,
  ) {}

  /** The server's key: the raw Ed25519 one, in base64url. */
  learnKey(text: string): void {
    if (text === this.keyText) return;
    this.key = createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x: text }, format: 'jwk' });
    this.keyText = text;
  }

  /** Whose account the ticket proves, which spends it, or why it proves none. */
  take(ticket: string): RankedStanding | RelayReason {
    const payload = this.signedPayload(ticket);
    if (payload === null || payload.relay !== this.relay) return { code: 'ticketInvalid' };
    const now = this.serverNow();
    for (const [nonce, exp] of this.spent) if (exp <= now) this.spent.delete(nonce);
    if (payload.exp <= now) return { code: 'ticketExpired' };
    if (this.spent.has(payload.nonce)) return { code: 'ticketUsed' };
    this.spent.set(payload.nonce, payload.exp);
    return ticketStanding(payload);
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
