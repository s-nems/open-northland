import type {
  RankedConfigAnswer,
  RankedMatch,
  RankedProfileAnswer,
  RankedSeason,
} from '@open-northland/data';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  NEWS_EVERY_MS,
  type RoomNews,
  roomNews,
} from '../../../../../../src/entries/main-menu/network/ranked/room/news.js';
import { accountId, MATCH, PAST, PROFILE, SEASON } from '../../../ranking/server.js';

const ASTRID = accountId(2);
const OGAR = accountId(1);
const OTHER = accountId(3);
const HOUR_MS = 3_600_000;
const WEEK_HOURS = 7 * 24;
const NOW = Date.parse('2030-02-10T12:00:00.000Z');

let shown: RoomNews | null = null;
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});
afterEach(() => {
  shown?.dispose();
  shown = null;
  vi.useRealTimers();
});

/** A match of the two that ended `hours` ago. */
const met = (hours: number, change: Partial<RankedMatch> = {}): RankedMatch => ({
  ...MATCH,
  endedAt: new Date(NOW - hours * HOUR_MS).toISOString(),
  ...change,
});

function server(season: RankedSeason | null, played: readonly RankedMatch[] = []) {
  const says = { season, played };
  const askConfig = vi.fn(
    async (): Promise<RankedConfigAnswer> => ({
      open: true,
      season: says.season,
      settings: null,
      relays: [],
    }),
  );
  const api = {
    matches: vi.fn(async () => {
      const value = { total: says.played.length, offset: 0, matches: [...says.played] };
      return { ok: true, value } as const;
    }),
    profile: vi.fn(async (account: string) => {
      const value: RankedProfileAnswer = account === OGAR ? PROFILE : { ...PROFILE, standing: null };
      return { ok: true, value } as const;
    }),
  };
  const onChanged = vi.fn();
  const news = roomNews({ api, askConfig, onChanged });
  shown = news;
  return { says, api, askConfig, news, onChanged };
}
const heard = () => vi.advanceTimersByTimeAsync(0);
const later = () => vi.advanceTimersByTimeAsync(NEWS_EVERY_MS);

it('tells of a season that began while the room waited, not of the one it was entered in', async () => {
  const { says, news, onChanged } = server(PAST);
  news.follow({ self: ASTRID, opponent: null });
  await heard();
  expect(news.season).toBeNull();
  says.season = null;
  await later();
  expect(news.season).toBeNull();
  says.season = SEASON;
  onChanged.mockClear();
  await later();
  expect(news.season).toBe(SEASON.name);
  expect(onChanged).toHaveBeenCalled();
});

it('knows the share a match counts for after others of the same two within a week', async () => {
  const other = { ...MATCH.players[1], id: OTHER } as RankedMatch['players'][number];
  const { says, api, news } = server(SEASON, [
    met(1),
    met(1),
    met(2, { weight: null }),
    met(3, { players: [...MATCH.players.slice(0, 1), other] }),
    met(WEEK_HOURS + 1),
  ]);
  news.follow({ self: ASTRID, opponent: OGAR });
  await heard();
  expect(api.matches).toHaveBeenCalledWith({ player: ASTRID, season: SEASON.id });
  expect(news.share).toBe(1);
  // The match just played settles a little after the next room with the same opponent opened.
  says.played = [met(0), ...says.played];
  await later();
  expect(news.share).toBe(0.5);
  news.follow({ self: ASTRID, opponent: OTHER });
  expect(news.share).toBe(1);
  await heard();
  expect(news.share).toBe(1);
});

it('knows where the two stand in the season, each asked for once', async () => {
  const { says, api, news } = server(PAST);
  news.follow({ self: ASTRID, opponent: null });
  await heard();
  news.follow({ self: ASTRID, opponent: OGAR });
  await heard();
  await later();
  expect(api.profile.mock.calls).toEqual([
    [ASTRID, { season: PAST.id }],
    [OGAR, { season: PAST.id }],
  ]);
  expect([news.placeOf(ASTRID), news.placeOf(OGAR)]).toEqual([null, PROFILE.standing?.place]);
  says.season = SEASON;
  await later();
  expect(api.profile).toHaveBeenLastCalledWith(OGAR, { season: SEASON.id });
});

it('asks nothing while the room is not open, nor after it closed', async () => {
  const { askConfig, news } = server(SEASON);
  await later();
  expect(askConfig).not.toHaveBeenCalled();
  news.follow({ self: ASTRID, opponent: OGAR });
  news.follow({ self: ASTRID, opponent: OGAR });
  await heard();
  expect(askConfig).toHaveBeenCalledOnce();
  news.follow(null);
  await later();
  expect(askConfig).toHaveBeenCalledOnce();
  news.follow({ self: ASTRID, opponent: OGAR });
  news.dispose();
  await later();
  expect(askConfig).toHaveBeenCalledTimes(2);
});
