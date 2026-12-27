import type { AccountId, ClosingReason, OfficialName, TicketAccount } from '@open-northland/net-protocol';
import type { OfficialHost } from './official-host.js';

/** How long the token of a player who is gone still stands for the account it was proved with. */
export const ADMISSION_KEPT_MS = 10 * 60 * 1000;

interface Admission {
  account: TicketAccount;
  /** Null while the player is here. */
  leftAt: number | null;
}

/**
 * Who may come onto the relay. An official one takes players with an account alone, each by a ticket good for
 * one entry. After it the token is enough for a while, so that neither a lost link nor a reload costs another.
 */
export class Entrance {
  /** By token. */
  private readonly admissions = new Map<string, Admission>();

  constructor(
    /** Null on a relay that is not official. */
    private readonly host: Pick<OfficialHost, 'needsAccount' | 'verifyEntry'> | null,
    /** Whether a room keeps something for the token, which holds the admission past its time. */
    private readonly awaited: (token: string) => boolean,
  ) {}

  /** Whether a nick alone gets nobody in, nor keeps them here outside a room. */
  get needsAccount(): boolean {
    return this.host?.needsAccount() === true;
  }

  /** The account that comes with `token`, null where a nick is enough, or why this player gets no further. */
  enter(token: string, ticket: string | undefined, now: number): TicketAccount | null | ClosingReason {
    const needed = this.host === null ? false : this.host.needsAccount();
    if (this.host === null || needed === false) return null;
    const proved = ticket === undefined || needed === null ? null : this.host.verifyEntry(ticket);
    if (proved !== null && !('code' in proved)) {
      this.admit(token, proved);
      return proved;
    }
    const known = this.admissions.get(token);
    if (known !== undefined && this.holds(token, known, now)) {
      known.leftAt = null;
      return known.account;
    }
    if (needed === null) return { code: 'accountsUnreachable' };
    return proved ?? { code: 'ticketRequired' };
  }

  /** The player with `token`, who is here, proved `account`. */
  admit(token: string, account: TicketAccount): void {
    this.admissions.set(token, { account, leftAt: null });
  }

  /** The player with `token` is neither connected nor in a room any more. */
  left(token: string, now: number): void {
    const gone = this.admissions.get(token);
    if (gone !== undefined) gone.leftAt = now;
    for (const [other, admission] of this.admissions)
      if (!this.holds(other, admission, now)) this.admissions.delete(other);
  }

  /** What accounts are called today. A deleted one lets nobody in again. */
  learn(names: readonly OfficialName[]): void {
    const today = new Map<AccountId, string | null>(names.map(({ account, name }) => [account, name]));
    for (const [token, admission] of this.admissions) {
      const { account } = admission.account;
      const name = today.get(account);
      if (name === null) this.admissions.delete(token);
      else if (name !== undefined) admission.account = { account, name };
    }
  }

  private holds(token: string, { leftAt }: Admission, now: number): boolean {
    return leftAt === null || now - leftAt < ADMISSION_KEPT_MS || this.awaited(token);
  }
}
