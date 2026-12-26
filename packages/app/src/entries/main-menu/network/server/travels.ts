import type { PlayerAccount } from '@open-northland/client-shell/api/account';
import { messages } from '@open-northland/i18n';
import type { EntryTicket } from '../entry/ticket.js';
import {
  type Arrival,
  type Comer,
  type Introduction,
  type Journey,
  setOut,
  type Traveller,
} from './journey.js';
import type { WayIn } from './way-in.js';

export interface PlayerTravelsDeps {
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

  const self = (): Comer =>
    byAccount
      ? { nick: player.name ?? messages().net.defaultNick, account: player.id }
      : { nick: nick(), account: null };
  async function introduce(url: string): Promise<Introduction> {
    if (!byAccount) return { ok: true, comer: self() };
    const asked = await entryTicket(url);
    if (!asked.ok) return asked;
    const { nick, account, ticket } = asked;
    return { ok: true, comer: { nick, account, ticket } };
  }
  const goOn = (way: WayIn): Journey => setOut(way, { byAccount, self, introduce, connect });

  return {
    /** They are on the relay, or on the way there, as their account and not by a nick. */
    get byAccount(): boolean {
      return byAccount;
    },
    set byAccount(as: boolean) {
      byAccount = as;
    },
    /** The player as a relay may still know this browser. */
    self,
    /** The player as the official relay at `url` is to know them. */
    introduce,
    /** Goes `way` in the background, which the player did not ask for. */
    setOut: goOn,
    get underWay(): boolean {
      return journey !== null;
    },
    /** Goes `way`, which the player asked for. Null once something else came first. */
    async go(way: WayIn): Promise<Arrival | null> {
      const mine = goOn(way);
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
