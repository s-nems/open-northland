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

/** Whom the player goes to the relays as, and their way onto an official one, from the entry or to the region of a
 *  room. */
export function playerTravels({ player, nick, connect, entryTicket }: PlayerTravelsDeps) {
  let byAccount = false;
  let journey: Journey | null = null;

  const self = (): RelayCredentials =>
    byAccount
      ? { nick: player.name ?? messages().net.defaultNick, account: player.id }
      : { nick: nick(), account: null };
  async function credentialsFor(url: string): Promise<CredentialsResult> {
    if (!byAccount) return { ok: true, credentials: self() };
    const asked = await entryTicket(url);
    if (!asked.ok) return asked;
    const { nick, account, ticket } = asked;
    return { ok: true, credentials: { nick, account, ticket } };
  }
  const inBackground = (way: WayIn): Journey =>
    startJourney(way, { byAccount, self, credentialsFor, connect });

  return {
    /** They are on the relay, or on the way there, as their account and not by a nick. */
    get byAccount(): boolean {
      return byAccount;
    },
    set byAccount(as: boolean) {
      byAccount = as;
    },
    /** Without a ticket, for a relay that may still know this browser. */
    self,
    /** For the official relay at `url`. */
    credentialsFor,
    /** Goes `way` in the background, which the player did not ask for. */
    inBackground,
    get underWay(): boolean {
      return journey !== null;
    },
    /** Goes `way`, which the player asked for. Null once something else came first. */
    async go(way: WayIn): Promise<Arrival | null> {
      const mine = inBackground(way);
      journey = mine;
      const arrival = await mine.ended;
      if (arrival?.connection === null && arrival.stale) await player.features(true);
      if (journey !== mine) {
        arrival?.connection?.dispose(false);
        return null;
      }
      journey = null;
      return arrival;
    },
    giveUp(): void {
      journey?.giveUp();
      journey = null;
    },
  };
}
export type PlayerTravels = ReturnType<typeof playerTravels>;
