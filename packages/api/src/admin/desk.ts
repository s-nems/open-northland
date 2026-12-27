import type { AccountRow, AccountStore } from '../auth/accounts.js';
import type { Database } from '../db/database.js';
import type { Match } from '../ranked/matches.js';
import type { Ranked } from '../ranked/ranked.js';

/** What a command works with. */
export interface Desk {
  readonly database: Database;
  readonly accounts: AccountStore;
  readonly ranked: Ranked;
  /** Where the server reads `ranked.json`. */
  readonly settingsPath: string;
  /** Where the server keeps the recordings of matches. */
  readonly recordingsDir: string;
  /** Whether the server runs matches again. */
  readonly reruns: boolean;
}

export function matchOf({ ranked }: Desk, id: string): Match {
  const match = ranked.matches.byId(id);
  if (match === null) throw new Error(`there is no match ${id}`);
  return match;
}

/** An account by its id or its name. The id goes first, so nobody passes for another by taking its id as a
 *  name. */
export function findAccount({ accounts }: Desk, player: string): AccountRow | null {
  return accounts.byId(player) ?? accounts.byName(player);
}

export function accountOf(desk: Desk, player: string): AccountRow {
  const account = findAccount(desk, player);
  if (account === null) throw noAccount(player);
  return account;
}

export function noAccount(player: string): Error {
  return new Error(`there is no account "${player}"`);
}

/** The account id of a player, deleted ones included: their matches keep it. */
export function playerOf(desk: Desk, player: string): string {
  return desk.accounts.isDeleted(player) ? player : accountOf(desk, player).id;
}
