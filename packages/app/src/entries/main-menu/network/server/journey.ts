import { runningGame } from '@open-northland/client-shell/update/outdated';
import { formatMessage, messages } from '@open-northland/i18n';
import type { ClosingCode, ServerMessage } from '@open-northland/net-protocol';
import type { NetworkConnection, TimedLinkReport } from '../../../../net/connection.js';
import {
  relayCloseText,
  relayFailureText,
  relayVersionGap,
  wantsTicket,
} from '../../../../net/relay-reason.js';
import { versionGapCard } from '../../version-gap.js';
import type { EntryTicket } from '../entry/ticket.js';
import type { Door, WayIn } from './way-in.js';

/** How long an official relay may take over an open link to let a player in and show them its lobby, and to open
 *  one where it gets several tries, before the player goes on to another relay. A design value. */
const ARRIVAL_LIMIT_MS = 10_000;

/** Whom a relay is to let in. */
export interface Comer {
  readonly nick: string;
  /** The account the nick is the name of, which the relay has to know them by; null for a mere nick. */
  readonly account: string | null;
  /** Proves the account; without it the relay may still know this browser from a moment ago. */
  readonly ticket?: string;
}

/** The player as a relay is to know them, or why the account cannot be proved to it. */
export type Introduction =
  | { readonly ok: true; readonly comer: Comer }
  | Extract<EntryTicket, { readonly ok: false }>;

/** What a player reads who gets no further. */
export interface Refusal {
  readonly text: string;
  /** Shown in place of `text`. */
  readonly card: HTMLElement | null;
  /** It is the relay's word, not the accounts server's or the page's own. */
  readonly ofRelay: boolean;
}

/** Who goes, and how they connect. */
export interface Traveller {
  /** By their account, not by a nick. */
  readonly byAccount: boolean;
  /** The player as a relay may still know this browser. */
  readonly self: () => Comer;
  readonly introduce: (url: string) => Promise<Introduction>;
  readonly connect: (url: string, comer: Comer) => Promise<NetworkConnection> | NetworkConnection;
}

/** A player who got nowhere. */
export interface Stranded {
  readonly connection: null;
  /** Null when no relay answered. */
  readonly why: Refusal | null;
  /** What the page knows of the accounts server is old: the session ended, or the accounts were switched on. */
  readonly stale: boolean;
  /** It may be over in a moment: the accounts server gave no ticket, or a relay that just started has not heard
   *  from it. */
  readonly passing: boolean;
}

/** The connection to the relay that let the player in, with its lobby, or the room it put them back into, on it. */
export type Arrival = { readonly connection: NetworkConnection } | Stranded;

export interface Journey {
  /** Null once it was given up. */
  readonly ended: Promise<Arrival | null>;
  /** Leaves no connection behind. */
  giveUp(): void;
}

/** Why a relay closed a connection. */
export interface Closing extends Refusal {
  /** A ticket, or another one, may get further. */
  readonly wantsTicket: boolean;
  /** The relay has not reached the accounts server since it started. */
  readonly early: boolean;
}

const EARLY: ClosingCode = 'accountsUnreachable';

export function closingOf(link: TimedLinkReport): Closing {
  const gap = relayVersionGap(link);
  return {
    text: relayCloseText(link),
    card: gap === null ? null : versionGapCard(gap, 'relay', runningGame()),
    ofRelay: true,
    wantsTicket: wantsTicket(link.reason),
    early: link.reason === EARLY,
  };
}

type Met = { readonly connection: NetworkConnection } | { readonly connection: null; readonly why: Hitch };
/** Null for a relay that did not answer; `broken` when this page reaches none at all. */
type Hitch = Closing | { readonly broken: Refusal } | null;

/** What a relay sends unasked to whoever arrives in its hall. */
const LOBBY: readonly ServerMessage['kind'][] = ['rooms', 'presence', 'hallChatHistory'];

/**
 * The one way onto an official relay: from the entry, to the region of a room, and to another region in the
 * background. Tries the doors of `way` until a relay lets the player in, beside whatever connection the screen
 * has meanwhile.
 */
export function setOut(way: WayIn, { byAccount, self, introduce, connect }: Traveller): Journey {
  let givenUp = false;
  let turnBack: () => void = () => undefined;

  async function meet(door: Door, comer: Comer): Promise<Met> {
    let connection: NetworkConnection;
    try {
      connection = await connect(door.url, comer);
    } catch (error) {
      return { connection: null, why: { broken: failed(error) } };
    }
    return new Promise((resolve) => {
      const heard = new Set<ServerMessage['kind']>();
      const since = performance.now();
      let drops = 0;
      let limit: ReturnType<typeof setTimeout> | undefined;
      const end = (met: Met): void => {
        clearTimeout(limit);
        unsubscribe();
        turnBack = () => undefined;
        // A seat this player may have there is not given up by not getting to it.
        if (met.connection === null) connection.dispose(false);
        resolve(met);
      };
      const fail = (why: Hitch): void => end({ connection: null, why });
      turnBack = () => fail(null);
      const unsubscribe = connection.subscribe((event) => {
        if (event.kind === 'failure') {
          if (event.what === 'worker') fail({ broken: failed(event.error) });
          return;
        }
        if (event.kind === 'message') {
          heard.add(event.message.kind);
          const { welcomed, room } = connection.client;
          if (welcomed && (room !== null || LOBBY.every((kind) => heard.has(kind)))) end({ connection });
          return;
        }
        if (event.state === 'closed') fail(closingOf(event));
        else if (event.state === 'reconnecting') {
          clearTimeout(limit);
          limit = undefined;
          drops++;
          // A relay that hangs takes long for each try.
          if (drops >= (door.tries ?? 1) || performance.now() - since >= ARRIVAL_LIMIT_MS) fail(null);
        }
        // Not sooner: a slow line may take long to bring the page's own network worker.
        else if (event.state === 'ok') limit ??= setTimeout(() => fail(null), ARRIVAL_LIMIT_MS);
      });
      if (givenUp) turnBack();
    });
  }

  async function travel(): Promise<Arrival | null> {
    let refused: Refusal | null = null;
    let passing = false;
    const stranded = (why: Refusal | null, more: Partial<Stranded> = {}): Stranded => ({
      connection: null,
      why,
      stale: false,
      passing: false,
      ...more,
    });
    let door = await way.next();
    while (door !== null && !givenUp) {
      const asked = door.known ? null : await (door.introduction ?? introduce(door.url));
      if (givenUp) break;
      const noTicket = asked === null || asked.ok ? null : asked;
      const unproved = noTicket === null ? null : { text: noTicket.text, card: null, ofRelay: false };
      if (noTicket?.signedOut === true) return stranded(unproved, { stale: true });
      if (noTicket?.relayUnknown === true) {
        refused ??= unproved;
        door = await way.next();
        continue;
      }
      // Without a ticket the relay is still tried: it may keep this browser's place in a game.
      const met: Met = await meet(door, asked?.ok === true ? asked.comer : self());
      if (met.connection !== null) {
        if (!givenUp) return met;
        met.connection.dispose(false);
        break;
      }
      if (givenUp) break;
      const { why } = met;
      if (why !== null && 'broken' in why) return stranded(why.broken);
      if (why?.wantsTicket === true) {
        // Whoever comes by a nick learns this way that the server has accounts by now.
        if (!byAccount) return stranded(why, { stale: true });
        // There is no ticket to be had for any relay.
        if (unproved !== null) return stranded(unproved, { passing: true });
        // One asked for ahead may have run out by now.
        if (door.known || door.introduction !== undefined) {
          door = { url: door.url, known: false };
          continue;
        }
      }
      if (why?.early === true) passing = true;
      refused ??= why;
      door = await way.next();
    }
    return givenUp ? null : stranded(refused, { passing });
  }

  return {
    ended: travel(),
    giveUp(): void {
      givenUp = true;
      turnBack();
    },
  };
}

const failed = (error: unknown): Refusal => ({
  text: formatMessage(messages().network.failed, { reason: relayFailureText(error) }),
  card: null,
  ofRelay: false,
});
