import { ApiClient, type ApiRequest } from '@open-northland/client-shell/api/client';
import { RankedApi } from '@open-northland/client-shell/api/ranked';
import type {
  RankedLadderAnswer,
  RankedMatch,
  RankedMatchesAnswer,
  RankedMatchPlayer,
  RankedPlayer,
  RankedProfileAnswer,
  RankedRegion,
  RankedSeason,
} from '@open-northland/data';
import { vi } from 'vitest';
import type { RankingPlace } from '../../../../src/entries/main-menu/ranked/context.js';
import { openRankingWindow } from '../../../../src/entries/main-menu/ranked/window.js';

/** A ranking window over a server the test plays. */

export const accountId = (n: number): string => String(n).padStart(16, '0');
export const OGAR = accountId(1);

export const player = (n: number, name: string | null, banned = false): RankedPlayer => ({
  id: accountId(n),
  name,
  banned,
});

export const SEASON: RankedSeason = {
  id: 2,
  name: 'Second',
  state: 'running',
  startsAt: '2030-02-01T12:00:00.000Z',
  endsAt: null,
};
export const PAST: RankedSeason = {
  id: 1,
  name: 'First',
  state: 'final',
  startsAt: '2030-01-01T12:00:00.000Z',
  endsAt: SEASON.startsAt,
};

export const standing = (
  place: number,
  of: RankedPlayer,
  region: RankedRegion | null = null,
): RankedLadderAnswer['rows'][number] => ({
  place,
  rating: 1800 - place,
  won: 9,
  lost: place,
  lastPlayedAt: '2030-02-03T12:00:00.000Z',
  player: of,
  region,
});

export const ladder = (
  rows: RankedLadderAnswer['rows'],
  season: RankedSeason | null = SEASON,
): RankedLadderAnswer => ({ season, total: rows.length, offset: 0, rows });

const seated = (of: RankedPlayer, seat: number, before: number, after: number): RankedMatchPlayer => ({
  ...of,
  seat,
  nation: 1,
  before,
  after,
  bonus: 0,
});

/** Astrid lost to Ogar, who sat second. */
export const MATCH: RankedMatch = {
  id: 'm1',
  season: SEASON.id,
  state: 'settled',
  map: 'forest',
  speed: 2,
  relay: 'eu',
  startedAt: '2030-02-03T10:00:00.000Z',
  endedAt: '2030-02-03T11:12:00.000Z',
  tick: 12 * 60 * 200,
  winner: OGAR,
  ending: 'resigned',
  weight: 1,
  players: [seated(player(2, 'Astrid'), 0, 1600, 1584), seated(player(1, 'Ogar'), 1, 1612, 1626)],
};

export const matchesOf = (...matches: RankedMatch[]): RankedMatchesAnswer => ({
  total: matches.length,
  offset: 0,
  matches,
});

export const PROFILE: RankedProfileAnswer = {
  player: player(1, 'Ogar'),
  season: SEASON,
  region: 'eu',
  standing: { place: 3, rating: 1626, won: 2, lost: 1, lastPlayedAt: MATCH.startedAt },
  history: [
    { at: '2030-02-01T13:00:00.000Z', rating: 1640 },
    { at: '2030-02-02T13:00:00.000Z', rating: 1612 },
    { at: '2030-02-03T11:12:00.000Z', rating: 1626 },
  ],
  matches: matchesOf(MATCH),
  against: null,
  badges: [{ season: PAST.id, name: PAST.name, place: 2 }],
  seasons: [
    { season: SEASON.id, name: SEASON.name, place: 3, rating: 1626, won: 2, lost: 1 },
    { season: PAST.id, name: PAST.name, place: 2, rating: 1701, won: 20, lost: 9 },
  ],
};

/** What the server says to a path under `/v1/ranked/`: null for no answer at all, 204 for done and 404 for
 *  an id nobody has. */
export type Says = (path: string, query: URLSearchParams, request: ApiRequest) => unknown;

export interface Setting {
  readonly viewer?: string | null;
}

export function openWindow(
  place: RankingPlace | readonly RankingPlace[],
  says: Says,
  { viewer = null }: Setting = {},
) {
  const asked: string[] = [];
  const send = vi.fn(async (request: ApiRequest) => {
    const { pathname, searchParams } = new URL(request.path, 'http://server');
    const path = pathname.replace('/v1/ranked/', '');
    asked.push(`${path}${searchParams.size === 0 ? '' : `?${searchParams}`}`);
    const answer = says(path, searchParams, request);
    if (answer === null) throw new Error('no link');
    if (answer === 404) return { status: 404, body: { error: 'notFound' } };
    if (answer === 204) return { status: 204 };
    return { status: 200, body: JSON.parse(JSON.stringify(answer)) as unknown };
  });
  const api = new RankedApi(new ApiClient({ send, read: send, transport: async () => 'token' }));
  const opened = openRankingWindow(document.body, 'kind' in place ? [place] : place, {
    api,
    viewer: Promise.resolve(viewer),
    maps: Promise.resolve(new Map()),
  });
  const root = document.querySelector<HTMLElement>('.ranking');
  if (root === null) throw new Error('the window did not open');
  return {
    ...opened,
    root,
    asked,
    text: (selector: string): string[] =>
      [...root.querySelectorAll<HTMLElement>(selector)].map(({ textContent }) => textContent ?? ''),
    /** The button whose words are `text`. */
    button(text: string): HTMLButtonElement {
      const found = [...root.querySelectorAll('button')].find((each) => each.textContent === text);
      if (found === undefined) throw new Error(`no button "${text}"`);
      return found;
    },
    press(key: string, on: Element = document.activeElement ?? root): KeyboardEvent {
      const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
      on.dispatchEvent(event);
      return event;
    },
  };
}
