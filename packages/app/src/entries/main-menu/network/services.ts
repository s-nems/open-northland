import type { PlayerAccount } from '@open-northland/client-shell/api/account';
import { pageApi } from '@open-northland/client-shell/api/page';
import { RankedApi } from '@open-northland/client-shell/api/ranked';
import { NetworkConnection } from '../../../net/connection.js';
import { pageIdentity, relayIdentity } from '../../../net/identity.js';
import { roomAssets } from './assets.js';
import { type EntryTicket, entryTicketFor } from './entry/ticket.js';
import { type RankedPlay, rankedPlay } from './ranked/play.js';
import { ticketFor } from './ranked/ticket.js';
import type { Traveller } from './server/journey.js';
import { pingRelay, type RelayPing } from './server/ping.js';
import { launchNetworkGame } from './start.js';

/** What the multiplayer screen takes from outside: the relays, the accounts server and the game. */
export interface NetworkScreenServices {
  readonly account: () => PlayerAccount;
  /** Onto an official relay. */
  readonly connect: Traveller['connect'];
  /** Onto a server of one's own. */
  readonly connectByNick: (url: string, nick: string) => NetworkConnection;
  readonly assets: typeof roomAssets;
  readonly startGame: typeof launchNetworkGame;
  readonly ping: RelayPing;
  readonly ticket: typeof ticketFor;
  readonly entryTicket: (address: string) => Promise<EntryTicket>;
  /** What the accounts server says of ranked play. */
  readonly ranked: (relay: Parameters<typeof rankedPlay>[0]['relay'], onChanged: () => void) => RankedPlay;
}

export const SERVICES: NetworkScreenServices = {
  account: () => pageApi().account,
  connect: async (url, { nick, account, ticket }) =>
    new NetworkConnection(url, {
      ...(await pageIdentity(url, nick, account)),
      ...(ticket === undefined ? {} : { ticket }),
    }),
  connectByNick: (url, nick) => new NetworkConnection(url, relayIdentity(url, nick)),
  assets: roomAssets,
  startGame: launchNetworkGame,
  ping: pingRelay,
  ticket: ticketFor,
  entryTicket: (address) => entryTicketFor(address),
  ranked: (relay, onChanged) => {
    const { client, account } = pageApi();
    return rankedPlay({ api: new RankedApi(client), account, relay, onChanged });
  },
};
