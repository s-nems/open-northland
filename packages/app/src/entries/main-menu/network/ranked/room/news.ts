import type { RankedApi } from '@open-northland/client-shell/api/ranked';
import {
  RANKED_REPEAT_WINDOW_MS,
  type RankedConfigAnswer,
  type RankedMatch,
  type RankedSeason,
  rankedRepeatWeight,
} from '@open-northland/data';

/** How often the accounts server is asked while the room is open. A design value. */
export const NEWS_EVERY_MS = 15_000;

/** The accounts in the room. */
export interface RoomPair {
  readonly self: string;
  readonly opponent: string | null;
}

/** What the accounts server knows of a waiting room that the relay does not say. */
export interface RoomNews {
  /** The name of a season that began while the room waited, else null. */
  readonly season: string | null;
  /** The share of the points the next match of the two counts for; 1 as long as it is not known. */
  readonly share: number;
  /** Where one of the two stands in the season's table; null without a place, or while it is not known. */
  placeOf(account: string): number | null;
  /** The pair in the open room, null while it is not open. */
  follow(pair: RoomPair | null): void;
  dispose(): void;
}

export type RoomNewsSource = (onChanged: () => void) => RoomNews;

export interface RoomNewsDeps {
  readonly api: Pick<RankedApi, 'matches' | 'profile'>;
  /** The config as it is now, null when no answer came. */
  readonly askConfig: () => Promise<RankedConfigAnswer | null>;
  readonly onChanged: () => void;
}

export function roomNews({ api, askConfig, onChanged }: RoomNewsDeps): RoomNews {
  let pair: RoomPair | null = null;
  let entered: number | null = null;
  let season: RankedSeason | null = null;
  let share = 1;
  /** Of the season by the id beside it, each asked for once: only a match moves them, and few end meanwhile. */
  let places = new Map<string, number | null>();
  let placesOf: number | null = null;
  let turn = 0;
  let timer: ReturnType<typeof setInterval> | undefined;

  async function ask(): Promise<void> {
    const mine = ++turn;
    const config = await askConfig();
    if (mine !== turn || config === null || config.season === null) return;
    season = config.season;
    entered ??= season.id;
    onChanged();
    await askPlaces(mine, season.id);
    if (mine !== turn || pair === null || pair.opponent === null) return;
    const { self, opponent } = pair;
    // The latest page of matches: a longer week of them is not worth another question.
    const played = await api.matches({ player: self, season: season.id });
    if (mine !== turn || !played.ok) return;
    const since = Date.now() - RANKED_REPEAT_WINDOW_MS;
    share = rankedRepeatWeight(played.value.matches.filter((match) => met(match, opponent, since)).length);
    onChanged();
  }
  async function askPlaces(mine: number, of: number): Promise<void> {
    if (placesOf !== of) places = new Map();
    placesOf = of;
    const wanted = [pair?.self, pair?.opponent].flatMap((account) => account ?? []);
    await Promise.all(
      wanted.map(async (account) => {
        if (places.has(account)) return;
        const asked = await api.profile(account, { season: of });
        if (mine !== turn || !asked.ok) return;
        places.set(account, asked.value.standing?.place ?? null);
        onChanged();
      }),
    );
  }
  function stop(): void {
    turn++;
    clearInterval(timer);
    timer = undefined;
  }
  return {
    get season() {
      return season === null || season.id === entered ? null : season.name;
    },
    get share() {
      return share;
    },
    placeOf: (account) => places.get(account) ?? null,
    follow(next) {
      const same = next?.self === pair?.self && next?.opponent === pair?.opponent;
      if (same) return;
      if (next !== null && next.opponent !== pair?.opponent) share = 1;
      pair = next;
      stop();
      if (next === null) return;
      timer = setInterval(() => void ask(), NEWS_EVERY_MS);
      void ask();
    },
    dispose: stop,
  };
}

/** Whether `match` counts and was played with `opponent` after `since`. */
function met({ weight, endedAt, players }: RankedMatch, opponent: string, since: number): boolean {
  if (weight === null || endedAt === null || Date.parse(endedAt) <= since) return false;
  return players.some((player) => player.id === opponent);
}
