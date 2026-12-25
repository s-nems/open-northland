import type { AccountId, RankedStanding } from '@open-northland/net-protocol';
import type {
  RankedHost,
  RankedMatch,
  RankedOutcome,
  RankedSettings,
  TicketRefusal,
} from '../../src/relay/ranked/host.js';

export const VIKING = 1;
export const FRANK = 2;
export const BYZANTINE = 3;
export const SARACEN = 4;
export const EGYPT = 7;

/** Three maps with one veto each; `brody` has two pairs, the others one. */
export const RANKED_SETTINGS: RankedSettings = {
  accepting: true,
  closesAt: null,
  pool: [
    { mapId: 'zatoka', pairs: [[0, 1]], peace: 60 },
    { mapId: 'wyspa', pairs: [[0, 1]], peace: 60 },
    {
      mapId: 'brody',
      pairs: [
        [0, 1],
        [2, 3],
      ],
      peace: 45,
    },
  ],
  nations: [VIKING, FRANK, BYZANTINE, SARACEN, EGYPT],
  vetoes: 1,
  vetoMs: 30_000,
  speeds: [3, 2],
};

export function standing(name: string, change: Partial<RankedStanding> = {}): RankedStanding {
  const account = `account-${name.toLowerCase()}`;
  return { account, name, rating: 1500, games: 0, won: 0, lost: 0, ...change };
}

/** The outside of ranked play with every answer in the test's hands. Its tickets read `<name>.<number>`
 *  and are good once. */
export class FakeRankedHost implements RankedHost {
  readonly relay = 'eu';
  current: RankedSettings | null = RANKED_SETTINGS;
  readonly stakesAsked: (readonly AccountId[])[] = [];
  readonly matches: RankedMatch[] = [];
  readonly outcomes: (readonly [matchId: string, outcome: RankedOutcome])[] = [];
  readonly lines: (readonly [matchId: string, line: string])[] = [];
  /** What the draws after this give, in order; 0 once they run out. */
  draws: number[] = [];
  /** The bound of every draw so far. */
  readonly drawnBelow: number[] = [];
  private readonly standings = new Map<string, RankedStanding>();
  private readonly spent = new Set<string>();
  private issued = 0;

  /** Whether players need an account to come to the relay. */
  accounts: boolean | null = false;

  /** A fresh ticket of the account `who`, for the relay and for a ranked room alike. */
  ticket(who: string | RankedStanding): string {
    const account = typeof who === 'string' ? standing(who) : who;
    const ticket = `${account.account}.${this.issued++}`;
    this.standings.set(ticket, account);
    return ticket;
  }

  readonly settings = (): RankedSettings | null => this.current;

  /** False while the accounts server does not answer. */
  answering = true;

  readonly reachable = (): boolean => this.answering;

  readonly needsAccount = (): boolean | null => this.accounts;

  readonly verifyEntry = (ticket: string): RankedStanding | TicketRefusal => this.verifyTicket(ticket);

  readonly verifyTicket = (ticket: string): RankedStanding | TicketRefusal => {
    const account = this.standings.get(ticket);
    if (account === undefined) return { code: 'ticketInvalid' };
    if (this.spent.has(ticket)) return { code: 'ticketUsed' };
    this.spent.add(ticket);
    return account;
  };

  readonly random = (below: number): number => {
    this.drawnBelow.push(below);
    const next = this.draws.shift() ?? 0;
    if (next >= below) throw new Error(`the test drew ${next} below ${below}`);
    return next;
  };

  readonly stakes = (accounts: readonly AccountId[]): void => {
    this.stakesAsked.push(accounts);
  };

  readonly started = (match: RankedMatch): void => {
    this.matches.push(match);
  };

  readonly record = (matchId: string, line: string): void => {
    this.lines.push([matchId, line]);
  };

  readonly ended = ({ matchId }: RankedMatch, outcome: RankedOutcome): void => {
    this.outcomes.push([matchId, outcome]);
  };
}
