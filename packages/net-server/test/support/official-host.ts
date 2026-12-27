import type {
  AccountId,
  AccountStanding,
  OfficialOutcome,
  OfficialSettings,
} from '@open-northland/net-protocol';
import type { OfficialHost, TicketRefusal } from '../../src/relay/official-host.js';
import type { RankedMatch } from '../../src/relay/ranked/match.js';

export const VIKING = 1;
export const FRANK = 2;
export const BYZANTINE = 3;
export const SARACEN = 4;
export const EGYPT = 7;

/** Three maps with one strike each; `brody` has two pairs, the others one. */
export const RANKED_SETTINGS: OfficialSettings = {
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
  speeds: [3, 2],
};

export function standing(name: string, change: Partial<AccountStanding> = {}): AccountStanding {
  const account = `account-${name.toLowerCase()}`;
  return { account, name, rating: 1500, games: 0, won: 0, lost: 0, ...change };
}

/** The host of an official relay with every answer in the test's hands. Its tickets read `<name>.<number>`
 *  and are good once. */
export class FakeOfficialHost implements OfficialHost {
  readonly relay = 'eu';
  current: OfficialSettings | null = RANKED_SETTINGS;
  readonly stakesAsked: (readonly AccountId[])[] = [];
  readonly matches: RankedMatch[] = [];
  readonly outcomes: (readonly [matchId: string, outcome: OfficialOutcome])[] = [];
  readonly lines: (readonly [matchId: string, line: string])[] = [];
  /** What the draws after this give, in order; 0 once they run out. */
  draws: number[] = [];
  /** The bound of every draw so far. */
  readonly drawnBelow: number[] = [];
  private readonly standings = new Map<string, AccountStanding>();
  private readonly spent = new Set<string>();
  private issued = 0;

  /** Whether players need an account to come to the relay. */
  accounts: boolean | null = false;

  /** A fresh ticket of the account `who`, for the relay and for a ranked room alike. */
  ticket(who: string | AccountStanding): string {
    const account = typeof who === 'string' ? standing(who) : who;
    const ticket = `${account.account}.${this.issued++}`;
    this.standings.set(ticket, account);
    return ticket;
  }

  readonly settings = (): OfficialSettings | null => this.current;

  /** False while the accounts server does not answer. */
  answering = true;

  readonly reachable = (): boolean => this.answering;

  readonly needsAccount = (): boolean | null => this.accounts;

  readonly verifyEntry = (ticket: string): AccountStanding | TicketRefusal => this.verifyTicket(ticket);

  readonly verifyTicket = (ticket: string): AccountStanding | TicketRefusal => {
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

  readonly ended = ({ matchId }: RankedMatch, outcome: OfficialOutcome): void => {
    this.outcomes.push([matchId, outcome]);
  };
}
