import type { ClosingCode } from '@open-northland/net-protocol';
import type { NetworkConnection, TimedLinkReport } from '../../../../net/connection.js';
import { type Closing, closingOf, type Refusal } from './journey.js';
import type { Door } from './way-in.js';

/** What became of the link under a lobby that stays on the screen. A new object each time that changes. */
export interface LostLink {
  /** Since when, by `performance.now()`. */
  readonly at: number;
  /** The link does not come back by itself: why, null for a reason that is no news to the player, and the door to
   *  try before those of other regions. */
  readonly closed: { readonly why: Refusal | null; readonly first: Door | null } | null;
}

/** How a link that will not reopen leaves the player. */
export interface LinkEnd {
  readonly why: Closing;
  /** The lobby stays on the screen, for which another relay is looked for. */
  readonly goesOn: boolean;
  /** The relay forgot the player and may let them in again by a new ticket. */
  readonly forgotten: boolean;
}

const REPLACED: ClosingCode = 'replaced';

/** The way of the player on one connection: whether its relay let them in, and what became of its link since. */
export function relayLink(connection: NetworkConnection, isOfficial: () => boolean) {
  let entered = false;
  let lost: LostLink | null = null;
  return {
    /** The relay let the player in. The lobby then stays on the screen whatever the link does. */
    get entered(): boolean {
      return entered;
    },
    /** Null while the link is up. */
    get lost(): LostLink | null {
      return lost;
    },
    /** Whether what is said to the relay reaches it now. */
    get reaches(): boolean {
      return connection.connected && lost === null;
    },
    /** The relay let the player in, or does again after a lost link. */
    letIn(): void {
      entered = true;
      lost = null;
    },
    /** The link is up again, silent, or down for now. */
    changed({ state, atMs }: TimedLinkReport): void {
      // After a reconnection it is the relay's welcome that ends the loss.
      if (state === 'ok' && connection.client.welcomed) lost = null;
      else if (state === 'reconnecting' || (state === 'quiet' && isOfficial()))
        lost ??= { at: atMs, closed: null };
    },
    /** The link will not reopen. */
    closed(report: TimedLinkReport, byAccount: boolean): LinkEnd {
      const why = closingOf(report);
      const forgotten = why.wantsTicket && byAccount;
      // Whoever plays on in another page of this browser goes nowhere from here.
      const over = why.wantsTicket || report.reason === REPLACED;
      const goesOn = entered && isOfficial() && (forgotten || !over);
      if (goesOn) {
        const first = forgotten ? { url: connection.url, known: false } : null;
        lost = { at: lost?.at ?? report.atMs, closed: { why: forgotten ? null : why, first } };
      }
      return { why, goesOn, forgotten };
    },
  };
}
export type RelayLink = ReturnType<typeof relayLink>;
