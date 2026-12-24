import {
  RANKED_PAGE,
  type RankedConfigAnswer,
  type RankedLadderAnswer,
  RankedLadderQuery,
  type RankedMatch,
  type RankedMatchAnswer,
  type RankedMatchesAnswer,
  RankedMatchesQuery,
  type RankedProfileAnswer,
  RankedProfileQuery,
  type RankedRelay,
  type RankedSeason,
  type RankedSeasonsAnswer,
  RankedSettings,
  type RankedStanding,
} from '@open-northland/data';
import { accountNameKey } from '../auth/name-key.js';
import type { PublicRead } from '../http/public-reads.js';
import { refused } from '../http/refusal.js';
import { counts, type Match, type MatchFilter } from './matches.js';
import { shownRating } from './players.js';
import type { Ranked } from './ranked.js';
import type { Standing } from './season-table.js';
import { type Season, seasonState } from './seasons.js';

const BADGE_PLACES = 3;

/** What everybody may read under `/v1/ranked/`; `official` are the relays ranked games are played on. */
export function rankedReads(ranked: Ranked, official: readonly RankedRelay[]): readonly PublicRead[] {
  const relays = official.map(({ id, url }): RankedRelay => ({ id, url }));
  const viewOf = (season: Season): RankedSeason => ({
    id: season.id,
    name: season.name,
    state: seasonState(season, ranked.now()),
    startsAt: iso(season.startsAt),
    endsAt: season.endsAt === null ? null : iso(season.endsAt),
  });
  /** The season asked for, or the running one; null before the first. */
  const seasonOf = (id: number | undefined): Season | null => {
    if (id === undefined) return ranked.seasons.current();
    const season = ranked.seasons.byId(id);
    if (season === null) throw refused({ error: 'notFound' });
    return season;
  };
  const pageOf = (filter: MatchFilter, offset = 0): RankedMatchesAnswer => {
    const total = ranked.matches.count(filter);
    // The database would read every row up to an offset past the end.
    const matches = offset < total ? ranked.matches.list(filter, RANKED_PAGE, offset) : [];
    return { total, offset, matches: matches.map(matchView) };
  };
  const honoursOf = (id: string): Pick<RankedProfileAnswer, 'badges' | 'seasons'> => {
    const places = new Map(ranked.ladder.places(id).map((standing) => [standing.season, standing]));
    const played = ranked.seasons.list().flatMap((season) => {
      const standing = places.get(season.id);
      return standing === undefined ? [] : [{ season, standing }];
    });
    return {
      badges: played
        .filter(
          ({ season, standing }) =>
            standing.place <= BADGE_PLACES && seasonState(season, ranked.now()) === 'final',
        )
        .map(({ season, standing }) => ({ season: season.id, name: season.name, place: standing.place })),
      seasons: played.map(({ season, standing: { place, rating, won, lost } }) => ({
        season: season.id,
        name: season.name,
        place,
        rating: shownRating(rating),
        won,
        lost,
      })),
    };
  };

  return [
    {
      path: /^\/v1\/ranked\/config$/,
      answer: async (): Promise<RankedConfigAnswer> => {
        const open = (await ranked.open()) !== null;
        const season = ranked.seasons.current();
        const file = await ranked.settings.current();
        return {
          open,
          season: season === null ? null : viewOf(season),
          // The schema leaves out what is the operator's alone.
          settings: file === null ? null : RankedSettings.parse(file),
          relays,
        };
      },
    },
    {
      path: /^\/v1\/ranked\/seasons$/,
      answer: (): RankedSeasonsAnswer => ({ seasons: ranked.seasons.list().map(viewOf) }),
    },
    {
      path: /^\/v1\/ranked\/ladder$/,
      answer: (_, query): RankedLadderAnswer => {
        const { season: id, region = null, offset = 0, q = '', around } = parsed(RankedLadderQuery, query);
        const season = seasonOf(id);
        if (season === null) return { season, total: 0, offset: 0, rows: [] };
        const from = around === undefined ? offset : { around };
        const page = ranked.ladder.page(season.id, { region, nameKey: accountNameKey(q) }, from);
        return {
          ...page,
          season: viewOf(season),
          rows: page.rows.map((row) => ({
            ...standingView(row),
            player: { id: row.account, name: row.name, banned: row.banned },
            region: row.region,
          })),
        };
      },
    },
    {
      path: /^\/v1\/ranked\/players\/([^/]+)$/,
      answer: ([id = ''], query): RankedProfileAnswer => {
        const { season: asked, viewer } = parsed(RankedProfileQuery, query);
        const name = ranked.players.name(id);
        if (name === undefined) throw refused({ error: 'notFound' });
        const player = { id, name, banned: ranked.players.isBanned(id) };
        const honours = honoursOf(id);
        const season = seasonOf(asked);
        if (season === null) return { ...NEVER_PLAYED, ...honours, player };
        const { players, ladder } = ranked;
        const standing = players.standing(season.id, id);
        return {
          player,
          season: viewOf(season),
          region: players.region(season.id, id),
          standing: standing === null ? null : standingView(standing),
          earlyExits: players.earlyExits(season.id, id),
          history: ladder
            .history(season.id, id)
            .map(({ at, rating }) => ({ at: iso(at), rating: shownRating(rating) })),
          matches: pageOf({ season: season.id, player: id }),
          against:
            viewer === undefined || viewer === id
              ? null
              : { won: players.wins(season.id, id, viewer), lost: players.wins(season.id, viewer, id) },
          ...honours,
        };
      },
    },
    {
      path: /^\/v1\/ranked\/matches$/,
      answer: (_, query): RankedMatchesAnswer => {
        const { offset, ...filter } = parsed(RankedMatchesQuery, query);
        return pageOf(filter, offset);
      },
    },
    {
      path: /^\/v1\/ranked\/matches\/([^/]+)$/,
      answer: ([id = '']): RankedMatchAnswer => {
        const match = ranked.matches.byId(id);
        if (match === null) throw refused({ error: 'notFound' });
        return { match: matchView(match) };
      },
    },
  ];
}

const NEVER_PLAYED: Omit<RankedProfileAnswer, 'player' | 'badges' | 'seasons'> = {
  season: null,
  region: null,
  standing: null,
  earlyExits: 0,
  history: [],
  matches: { total: 0, offset: 0, matches: [] },
  against: null,
};

/** A schema of `packages/data`, as far as a read uses it. */
interface QuerySchema<Query> {
  safeParse(raw: unknown): { readonly success: true; readonly data: Query } | { readonly success: false };
}

function parsed<Query>(schema: QuerySchema<Query>, query: URLSearchParams): Query {
  const result = schema.safeParse(Object.fromEntries(query));
  if (!result.success) throw refused({ error: 'badRequest' });
  return result.data;
}

function iso(time: number): string {
  return new Date(time).toISOString();
}

function standingView({
  place,
  rating,
  won,
  lost,
  ratedAt,
}: Omit<Standing, 'account' | 'deviation'>): RankedStanding {
  return { place, rating: shownRating(rating), won, lost, lastPlayedAt: iso(ratedAt) };
}

/** The match as everybody may see it. What the relay claims about one in review stays inside, unless it was
 *  settled so before and its points stand. */
function matchView(match: Match): RankedMatch {
  const counted = counts(match);
  return {
    id: match.id,
    season: match.season,
    state: match.state,
    map: match.map,
    relay: match.relay,
    startedAt: iso(match.startedAt),
    endedAt: match.endedAt === null ? null : iso(match.endedAt),
    tick: match.tick,
    winner: counted ? match.winner : null,
    ending: counted || match.state === 'noResult' ? match.ending : null,
    leftBy: match.state === 'aborted' ? match.leftBy : null,
    weight: match.weight,
    recorded: match.recording !== null,
    players: match.players.map(({ account: id, name, banned, seat, nation, change }) => ({
      id,
      name,
      banned,
      seat,
      nation,
      before: change === null ? null : shownRating(change.before),
      after: change === null ? null : shownRating(change.after),
    })),
  };
}
