import { randomInt } from 'node:crypto';
import { join } from 'node:path';
import type { RankedHost } from '../../relay/ranked/host.js';
import type { Relay } from '../../relay/relay.js';
import type { RelayLog } from '../../relay/relay-log.js';
import type { RankedConfig } from '../config.js';
import { RankedApi } from './api-client.js';
import { relayKey } from './key.js';
import { MatchFiles } from './match-files.js';
import { MatchQueue } from './match-queue.js';
import { Stakes } from './stakes.js';
import { Sync } from './sync.js';
import { Tickets } from './tickets.js';

/** How often the host polls the link. */
export const LINK_POLL_MS = 250;
const MATCHES_DIR = 'matches';

export interface LinkClocks {
  /** Monotonic milliseconds. */
  readonly now?: () => number;
  /** Unix epoch milliseconds. */
  readonly wallClock?: () => number;
}

/** The settings of the link, and the address players reach this relay at, when it was told one. */
export interface LinkConfig extends RankedConfig {
  readonly publicUrl: string | null;
}

/** The part of the relay the link speaks to. */
export type LinkedRelay = Pick<
  Relay,
  | 'hallOccupied'
  | 'rankedRooms'
  | 'showRemoteRooms'
  | 'hearHall'
  | 'ownHallLines'
  | 'hallAccounts'
  | 'learnNames'
  | 'rankedPointsMoved'
  | 'rankedStakes'
  | 'rankedResult'
>;

/** An official relay's link to the accounts server: what the relay's ranked games need of the outside. */
export interface RankedLink {
  readonly host: RankedHost;
  /** For `RelayOptions.hallSaid`. */
  readonly hallSaid: Sync['said'];
  poll(): void;
  /** Everything known of the matches is on the disk once this resolves. */
  close(): Promise<void>;
}

/**
 * Opens the link of `relay`, which the host makes with it and hands over by its first use. Throws when the
 * directory cannot be used or holds a broken key. Nothing in it waits: what takes time goes on beside the
 * relay's polls, and its faults end in the log.
 */
export function openRankedLink(
  config: LinkConfig,
  relay: () => LinkedRelay,
  log: RelayLog,
  { now = () => performance.now(), wallClock = Date.now }: LinkClocks = {},
): RankedLink {
  const { privateKey, publicKey } = relayKey(config.dir);
  log('ranked relay', {
    relay: config.id,
    api: config.api,
    publicKey,
    // For the accounts server's list of relays; its operator fills in the region.
    apiRankedRelays: `${config.id}=<region>,${config.publicUrl ?? '<wss address>'},${publicKey}`,
  });
  const api = new RankedApi(config, privateKey, wallClock);
  const tickets = new Tickets(config.id, () => api.serverNow());
  const queue = new MatchQueue({
    api,
    files: new MatchFiles(join(config.dir, MATCHES_DIR), log),
    settled: (matchId, settlement) => relay().rankedResult(matchId, settlement),
    log,
    wallClock,
  });
  const sync = new Sync({
    api,
    relayId: config.id,
    relay,
    live: () => queue.live(),
    ticketKey: (key) => tickets.learnKey(key),
    back: () => queue.retryNow(),
    log,
  });
  const stakes = new Stakes(api, (known) => relay().rankedStakes(known), log);
  return {
    host: {
      relay: config.id,
      settings: () => sync.settings,
      reachable: () => sync.reachable,
      needsAccount: () => tickets.given,
      verifyEntry: (ticket) => tickets.takeEntry(ticket),
      verifyTicket: (ticket) => tickets.takeRanked(ticket),
      random: (below) => randomInt(below),
      stakes: (accounts) => stakes.ask(accounts),
      started: (match) => queue.started(match),
      record: (matchId, line) => queue.record(matchId, line),
      ended: (match, outcome) => queue.ended(match, outcome),
    },
    hallSaid: (line) => sync.said(line),
    poll: () => {
      const time = now();
      sync.poll(time);
      stakes.poll(time);
      queue.poll(time);
    },
    close: () => {
      api.close();
      return queue.close();
    },
  };
}
