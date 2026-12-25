import type { RankedSettingsFile } from '@open-northland/data';
import { AccountStore } from '../../src/auth/accounts.js';
import { type Database, MEMORY_DATABASE, openDatabase } from '../../src/db/database.js';
import type { Match, Verdict } from '../../src/ranked/matches.js';
import { Ranked } from '../../src/ranked/ranked.js';

export const DAY_MS = 86_400_000;
export const HOUR_MS = 3_600_000;
export const START = Date.UTC(2030, 0, 1);

export const SETTINGS: RankedSettingsFile = {
  accepting: true,
  closesAt: null,
  vetoes: 1,
  vetoSeconds: 30,
  peaceMinutes: 60,
  speeds: [3, 2],
  nations: [1, 2, 3],
  pool: [
    { map: 'first', pairs: [[0, 1]] },
    { map: 'second', pairs: [[0, 1]] },
    { map: 'third', pairs: [[0, 1]] },
  ],
  notices: ['ended'],
};

/** Ranked play on a database of its own, its clock and settings in the test's hands. */
export interface RankedWorld {
  readonly database: Database;
  readonly accounts: AccountStore;
  readonly ranked: Ranked;
  now: number;
  settings: RankedSettingsFile | null;
  /** Makes an account and returns its id. */
  join(name: string): string;
  /** Enters a match that starts now, as a relay with a right clock tells it. */
  start(id: string, a: string, b: string): Match | null;
  /** Lets the relay's verdict on a match arrive now. */
  end(id: string, verdict: Verdict): Match | null;
  /** A match won at `day` days after `START`. */
  play(id: string, winner: string, loser: string, day: number): void;
}

export const won = (winner: string): Verdict => ({ state: 'settled', winner, ending: 'defeat' });

export function rankedWorld(path = MEMORY_DATABASE): RankedWorld {
  const { database } = openDatabase(path);
  const accounts = new AccountStore(database, () => world.now);
  const ranked = new Ranked({
    database,
    settings: { current: async () => world.settings },
    now: () => world.now,
  });
  const present = () => ({ at: world.now, sentAt: world.now });
  const world: RankedWorld = {
    database,
    accounts,
    ranked,
    now: START,
    settings: SETTINGS,
    join: (name) => {
      const account = accounts.create({ name, terms: 1, passwordHash: null });
      if (account === null) throw new Error(`${name} is taken`);
      return account.id;
    },
    start: (id, a, b) => {
      const [ofA, ofB] = [1, 2] as const;
      const players = [
        { account: a, seat: 0, nation: ofA },
        { account: b, seat: 1, nation: ofB },
      ] as const;
      const [speed] = SETTINGS.speeds;
      return ranked.matches.start({ id, relay: 'eu', map: 'first', speed, players }, present());
    },
    end: (id, verdict) => ranked.matches.decide(id, verdict, 'relay', { endedAt: present() }),
    play: (id, winner, loser, day) => {
      world.now = START + day * DAY_MS;
      world.start(id, winner, loser);
      world.end(id, won(winner));
    },
  };
  return world;
}
