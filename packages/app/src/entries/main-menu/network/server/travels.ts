import type { PlayerAccount } from '@open-northland/client-shell/api/account';
import { messages } from '@open-northland/i18n';
import type { EntryTicket } from '../entry/ticket.js';
import {
  type Arrival,
  type CredentialsResult,
  type Journey,
  type RelayCredentials,
  startJourney,
  type Traveller,
} from './journey.js';
import type { WayIn } from './way-in.js';

interface PlayerTravelsDeps {
  readonly player: PlayerAccount;
  /** The nick the player typed. */
  readonly nick: () => string;
  readonly connect: Traveller['connect'];
  readonly entryTicket: (address: string) => Promise<EntryTicket>;
}

/** The player's way onto an official relay, by their account or by a nick: from the entry, or to the region of a
 *  room. */
export function playerTravels({ player, nick, connect, entryTicket }: PlayerTravelsDeps) {
  let underWay: { readonly journey: Journey; readonly byAccount: boolean } | null = null;

  const self = (byAccount: boolean): RelayCredentials =>
    byAccount
      ? { nick: player.name ?? messages().net.defaultNick, account: player.id }
      : { nick: nick(), account: null };
  async function credentialsFor(url: string, byAccount: boolean): Promise<CredentialsResult> {
    if (!byAccount) return { ok: true, credentials: self(false) };
    const asked = await entryTicket(url);
    if (!asked.ok) return asked;
    const { nick, account, ticket } = asked;
    return { ok: true, credentials: { nick, account, ticket } };
  }
  const inBackground = (way: WayIn, byAccount: boolean): Journey =>
    startJourney(way, {
      byAccount,
      self: () => self(byAccount),
      credentialsFor: (url) => credentialsFor(url, byAccount),
      connect,
    });

  return {
    /** Without a ticket, for a relay that may still know this browser. */
    self,
    /** For the official relay at `url`. */
    credentialsFor,
    /** Goes `way` in the background, which the player did not ask for. */
    inBackground,
    /** The way the player asked for last, null when they are on none. */
    get underWay(): { readonly byAccount: boolean } | null {
      return underWay;
    },
    /** Goes `way`, which the player asked for. Null once something else came first. */
    async go(way: WayIn, byAccount: boolean): Promise<Arrival | null> {
      const mine = { journey: inBackground(way, byAccount), byAccount };
      underWay = mine;
      const arrival = await mine.journey.ended;
      if (arrival?.connection === null && arrival.stale) await player.features(true);
      if (underWay !== mine) {
        arrival?.connection?.dispose(false);
        return null;
      }
      underWay = null;
      return arrival;
    },
    giveUp(): void {
      underWay?.journey.giveUp();
      underWay = null;
    },
  };
}
export type PlayerTravels = ReturnType<typeof playerTravels>;
