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
import type { RelayCandidate, WayIn } from './way-in.js';

/** How long a relay may take over an open link to send its lobby, before the next one is tried. A design value. */
const ARRIVAL_LIMIT_MS = 10_000;

/** What a relay lets a player in by. */
export interface RelayCredentials {
  readonly nick: string;
  /** The account the nick is the name of, which the relay has to know them by; null for a mere nick. */
  readonly account: string | null;
  /** Proves the account; without it the relay may still know this browser from a moment ago. */
  readonly ticket?: string;
}

/** The credentials for one relay, or why the account cannot be proved to it. */
export type CredentialsResult =
  | { readonly ok: true; readonly credentials: RelayCredentials }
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
  /** Without a ticket, for a relay that may still know this browser. */
  readonly self: () => RelayCredentials;
  readonly credentialsFor: (url: string) => Promise<CredentialsResult>;
  readonly connect: (
    url: string,
    credentials: RelayCredentials,
  ) => Promise<NetworkConnection> | NetworkConnection;
}

/** No relay let the player in. */
export interface NoRelay {
  readonly connection: null;
  /** Null when no relay answered. */
  readonly why: Refusal | null;
  /** What the page knows of the accounts server is old: the session ended, or the accounts were switched on. */
  readonly stale: boolean;
  /** It may be over in a moment: the accounts server gave no ticket, or a relay that just started has not heard
   *  from it. */
  readonly temporary: boolean;
}

/** The connection to the relay that let the player in, with its lobby, or the room it put them back into, on it. */
export type Arrival = { readonly connection: NetworkConnection } | NoRelay;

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

type Attempt =
  | { readonly connection: NetworkConnection }
  | { readonly connection: null; readonly why: Failure };
/** Null for a relay that did not answer; `broken` when this page reaches none at all. */
type Failure = Closing | { readonly broken: Refusal } | null;

/** What a relay sends unasked to whoever arrives in its hall. */
const LOBBY: readonly ServerMessage['kind'][] = ['rooms', 'presence', 'hallChatHistory'];

/**
 * The one way onto an official relay: from the entry, to the region of a room, and to another region in the
 * background. Tries the relays of `way` until a relay lets the player in, beside whatever connection the screen
 * has meanwhile.
 */
export function startJourney(way: WayIn, { byAccount, self, credentialsFor, connect }: Traveller): Journey {
  let givenUp = false;
  let turnBack: () => void = () => undefined;

  async function attempt(candidate: RelayCandidate, credentials: RelayCredentials): Promise<Attempt> {
    let connection: NetworkConnection;
    try {
      connection = await connect(candidate.url, credentials);
    } catch (error) {
      return { connection: null, why: { broken: failed(error) } };
    }
    return new Promise((resolve) => {
      const heard = new Set<ServerMessage['kind']>();
      const since = performance.now();
      let drops = 0;
      let limit: ReturnType<typeof setTimeout> | undefined;
      const end = (result: Attempt): void => {
        clearTimeout(limit);
        unsubscribe();
        turnBack = () => undefined;
        // A seat this player may have there is not given up by not getting to it.
        if (result.connection === null) connection.dispose(false);
        resolve(result);
      };
      const fail = (why: Failure): void => end({ connection: null, why });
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
          if (drops >= (candidate.tries ?? 1) || performance.now() - since >= ARRIVAL_LIMIT_MS) fail(null);
        }
        // Not sooner: a slow line may take long to bring the page's own network worker.
        else if (event.state === 'ok') limit ??= setTimeout(() => fail(null), ARRIVAL_LIMIT_MS);
      });
      if (givenUp) turnBack();
    });
  }

  async function travel(): Promise<Arrival | null> {
    let refused: Refusal | null = null;
    let temporary = false;
    const noRelay = (why: Refusal | null, more: Partial<NoRelay> = {}): NoRelay => ({
      connection: null,
      why,
      stale: false,
      temporary: false,
      ...more,
    });
    let candidate = await way.next();
    while (candidate !== null && !givenUp) {
      const asked = candidate.known ? null : await (candidate.credentials ?? credentialsFor(candidate.url));
      if (givenUp) break;
      const noTicket = asked === null || asked.ok ? null : asked;
      const unproved = noTicket === null ? null : { text: noTicket.text, card: null, ofRelay: false };
      if (noTicket?.signedOut === true) return noRelay(unproved, { stale: true });
      if (noTicket?.relayUnknown === true) {
        refused ??= unproved;
        candidate = await way.next();
        continue;
      }
      // Without a ticket the relay is still tried: it may keep this browser's place in a game.
      const tried: Attempt = await attempt(candidate, asked?.ok === true ? asked.credentials : self());
      if (tried.connection !== null) {
        if (!givenUp) return tried;
        tried.connection.dispose(false);
        break;
      }
      if (givenUp) break;
      const { why } = tried;
      if (why !== null && 'broken' in why) return noRelay(why.broken);
      if (why?.wantsTicket === true) {
        // Whoever comes by a nick learns this way that the server has accounts by now.
        if (!byAccount) return noRelay(why, { stale: true });
        // There is no ticket to be had for any relay.
        if (unproved !== null) return noRelay(unproved, { temporary: true });
        // One asked for ahead may have run out by now.
        if (candidate.known || candidate.credentials !== undefined) {
          candidate = { url: candidate.url, known: false };
          continue;
        }
      }
      if (why?.early === true) temporary = true;
      refused ??= why;
      candidate = await way.next();
    }
    return givenUp ? null : noRelay(refused, { temporary });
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
