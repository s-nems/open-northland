import {
  RANKED_NEWCOMER,
  RANKED_REPEAT_WINDOW_MS,
  RANKED_START_RATING,
  type RankedSkill,
  rankedBonus,
  rankedRepeatWeight,
  restedSkill,
  skillAfterGame,
} from '@open-northland/data';

/** A settled match as the table counts it. */
export interface CountedMatch {
  readonly id: string;
  readonly endedAt: number;
  readonly winner: string;
  readonly loser: string;
}

/** A player's row of a season's table, there from the first settled match. */
export interface Standing {
  readonly account: string;
  readonly place: number;
  /** The player's points, the season's bonus included. */
  readonly rating: number;
  readonly deviation: number;
  readonly won: number;
  readonly lost: number;
  /** When the last match that moved the rating ended. */
  readonly ratedAt: number;
}

/** What one match did to one player. */
export interface RatingChange {
  readonly before: number;
  readonly after: number;
  /** What of the change is the bonus for one of the first games. */
  readonly bonus: number;
  /** Null before the player's first match of the season. */
  readonly placeBefore: number | null;
  readonly placeAfter: number;
}

export interface RatedMatch {
  readonly weight: number;
  readonly winner: RatingChange;
  readonly loser: RatingChange;
}

export interface SeasonTable {
  /** In the order of the matches given. */
  readonly matches: readonly RatedMatch[];
  /** In order of place. */
  readonly standings: readonly Standing[];
}

type Row = Omit<Standing, 'place'>;

/** The better rating first, then more games won, then who got there first. */
function byPlace(a: Row, b: Row): number {
  return b.rating - a.rating || b.won - a.won || a.ratedAt - b.ratedAt || (a.account < b.account ? -1 : 1);
}

/** The players in order of place, kept so while ratings move. */
class Ranking {
  private readonly rows: Row[] = [];
  private readonly byAccount = new Map<string, Row>();

  get(account: string): Row | null {
    return this.byAccount.get(account) ?? null;
  }

  place(row: Row): number {
    return this.position(row) + 1;
  }

  put(row: Row): void {
    const was = this.get(row.account);
    if (was !== null) this.rows.splice(this.position(was), 1);
    this.rows.splice(this.position(row), 0, row);
    this.byAccount.set(row.account, row);
  }

  standings(): readonly Standing[] {
    return this.rows.map((row, index) => ({ ...row, place: index + 1 }));
  }

  /** How many stand above the row, by halving: `byPlace` never calls two players equal. */
  private position(row: Row): number {
    let low = 0;
    let high = this.rows.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      const other = this.rows[middle];
      if (other !== undefined && byPlace(other, row) < 0) low = middle + 1;
      else high = middle;
    }
    return low;
  }
}

/** A season's table from nothing but its settled matches, given in the order they ended. */
export function rateSeason(counted: readonly CountedMatch[]): SeasonTable {
  const ranking = new Ranking();
  /** When the games of each pair within the repeat window ended. */
  const meetings = new Map<string, readonly number[]>();

  const matches = counted.map(({ endedAt, winner, loser }): RatedMatch => {
    const pair = winner < loser ? `${winner} ${loser}` : `${loser} ${winner}`;
    const recent = (meetings.get(pair) ?? []).filter((met) => endedAt - met < RANKED_REPEAT_WINDOW_MS);
    const weight = rankedRepeatWeight(recent.length);
    meetings.set(pair, [...recent, endedAt]);

    const winnerWas = ranking.get(winner);
    const loserWas = ranking.get(loser);
    const winnerPlace = winnerWas === null ? null : ranking.place(winnerWas);
    const loserPlace = loserWas === null ? null : ranking.place(loserWas);
    const winnerSkill = skillAt(winnerWas, endedAt);
    const loserSkill = skillAt(loserWas, endedAt);
    const winnerIs = rowOf(
      winner,
      skillAfterGame(winnerSkill, loserSkill, true, weight),
      { won: (winnerWas?.won ?? 0) + 1, lost: winnerWas?.lost ?? 0 },
      endedAt,
    );
    const loserIs = rowOf(
      loser,
      skillAfterGame(loserSkill, winnerSkill, false, weight),
      { won: loserWas?.won ?? 0, lost: (loserWas?.lost ?? 0) + 1 },
      endedAt,
    );
    ranking.put(winnerIs);
    ranking.put(loserIs);
    const change = (before: Row | null, after: Row, placeBefore: number | null): RatingChange => ({
      before: before?.rating ?? RANKED_START_RATING,
      after: after.rating,
      bonus: bonusIn(after) - bonusIn(before),
      placeBefore,
      placeAfter: ranking.place(after),
    });
    return {
      weight,
      winner: change(winnerWas, winnerIs, winnerPlace),
      loser: change(loserWas, loserIs, loserPlace),
    };
  });

  return { matches, standings: ranking.standings() };
}

function rowOf(
  account: string,
  { rating, deviation }: RankedSkill,
  record: Pick<Standing, 'won' | 'lost'>,
  ratedAt: number,
): Row {
  return { account, rating: rating + bonusIn(record), deviation, ...record, ratedAt };
}

/** The bonus in the points of a player with this record. */
function bonusIn(record: Pick<Standing, 'won' | 'lost'> | null): number {
  return record === null ? 0 : rankedBonus(record.won + record.lost);
}

/** What the row's player can do at `at`, or a newcomer without one. */
export function skillAt(row: Row | null, at: number): RankedSkill {
  if (row === null) return RANKED_NEWCOMER;
  const skill = { rating: row.rating - bonusIn(row), deviation: row.deviation };
  return restedSkill(skill, at - row.ratedAt);
}
