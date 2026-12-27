// @vitest-environment jsdom
import { formatMessage, messages, tribeName } from '@open-northland/i18n';
import type { RankedSession } from '@open-northland/net-client';
import type { RankedPlayerView } from '@open-northland/net-protocol';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type RankedResultDeps, rankedResultSource } from '../../../../src/hud/dom/ranked/result.js';
import { rankedPlayer, rankedSession } from '../../ranked/session.js';

const decided = { matchId: 'm1', winner: 'Ania', reason: 'resigned' } as const;
const rated = {
  matchId: 'm1',
  state: 'rated',
  changes: [
    { nick: 'Ania', account: 'account-Ania', before: 1500, after: 1514, bonus: 0, place: 2, placeBefore: 3 },
    {
      nick: 'Bjorn',
      account: 'account-Bjorn',
      before: 1500,
      after: 1487,
      bonus: 0,
      place: 5,
      placeBefore: 5,
    },
  ],
} as const;

const motion = { reduced: true };
let frames: FrameRequestCallback[] = [];
beforeEach(() => {
  motion.reduced = true;
  frames = [];
  vi.stubGlobal('matchMedia', () => ({ matches: motion.reduced }));
  vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => frames.push(run));
  vi.stubGlobal('cancelAnimationFrame', () => undefined);
});
afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const room = (bjorn: Partial<RankedPlayerView> = {}) => ({
  phase: 'decided' as const,
  players: [rankedPlayer('Ania'), rankedPlayer('Bjorn', bjorn)],
});

function window(over: Partial<RankedResultDeps> = {}) {
  const at: { session: RankedSession; linkClosed: boolean } = {
    linkClosed: false,
    session: rankedSession({ decided }, room()),
  };
  const deps: RankedResultDeps = {
    nick: 'Ania',
    session: () => at.session,
    linkClosed: () => at.linkClosed,
    speed: 3,
    season: () => null,
    colourOf: () => null,
    watchReplay: null,
    report: vi.fn(),
    ...over,
  };
  const source = rankedResultSource(deps);
  const open = () => {
    const part = source.open();
    document.body.replaceChildren(part.players, part.problem, ...part.actions, ...part.aside);
    return part;
  };
  const texts = (part: string) =>
    [...document.querySelectorAll(`.on-ranked-result__${part}`)].map((node) => node.textContent);
  const points = () => texts('points');
  const standings = () => texts('standing');
  return { at, deps, open, points, standings };
}

describe('the result of a ranked match', () => {
  it('heads the window with the verdict, how it came, the map and the speed, and the season', () => {
    const { at, open } = window({ season: () => 'Season 1' });
    const part = open();
    const { hud, rankedGame } = messages();
    expect(part.head('Wyspa, 1:24')).toEqual({
      title: hud.matchWonTitle,
      outcome: 'victory',
      facts: expect.stringMatching(/Bjorn.* · Wyspa, 1:24 · .*3/),
      aside: 'Season 1',
    });
    at.session = { ...at.session, result: { matchId: 'm1', state: 'review' } };
    expect(part.head(null)).toMatchObject({ title: rankedGame.result.checking, outcome: 'undecided' });
  });

  it('fills the points in by itself once the server counted them', () => {
    const { at, open, points, standings } = window();
    const { counting, pending, later, placeMoved } = messages().rankedGame.result;
    const part = open();
    expect([part.head(null).outcome, points()]).toEqual(['victory', ['1500', '1500']]);
    expect(standings()).toEqual([counting, counting]);
    at.session = { ...at.session, result: { matchId: 'm1', state: 'pending' } };
    part.refresh();
    expect(standings()).toEqual([pending, pending]);
    // Nobody is left to tell of them.
    at.linkClosed = true;
    part.refresh();
    expect(standings()).toEqual([later, later]);
    at.session = { ...at.session, result: rated };
    part.refresh();
    expect(points()).toEqual(['1514', '1487']);
    expect(standings()).toEqual([
      formatMessage(placeMoved, { place: '2', before: '3' }),
      formatMessage(messages().networkRanked.own.place, { place: '5' }),
    ]);
  });

  it('tells the bonus beside the place of whom it was given', () => {
    const { at, open, standings } = window();
    const [own, other] = rated.changes;
    at.session = { ...at.session, result: { ...rated, changes: [{ ...own, bonus: 50 }, other] } };
    open();
    const bonus = formatMessage(messages().ranking.match.bonus, { points: '+50' });
    expect(standings().map((text) => text?.includes(bonus))).toEqual([true, false]);
  });

  it('names each player’s nation, as the start revealed it', () => {
    window().open();
    const about = [...document.querySelectorAll('.on-ranked-result__about')].map((node) => node.textContent);
    expect(about).toEqual([`${messages().rankedGame.result.you} · ${tribeName(1)}`, tribeName(2)]);
  });

  it('counts the points before the player’s eyes once, however often the window opens', () => {
    motion.reduced = false;
    const { at, open, points } = window();
    at.session = { ...at.session, result: rated };
    open();
    expect(points()).toEqual(['1500', '1500']);
    while (frames.length > 0) frames.shift()?.(performance.now() + 60_000);
    expect(points()).toEqual(['1514', '1487']);
    open();
    expect([points(), frames]).toEqual([['1514', '1487'], []]);
  });

  it('offers a replay only of a match that had a game', () => {
    const { watch } = messages().ranking.replay;
    const names = (watchReplay: RankedResultDeps['watchReplay']) =>
      window({ watchReplay })
        .open()
        .actions.map(({ textContent }) => textContent);
    expect(names(null)).not.toContain(watch);
    expect(names(async () => null)).toContain(watch);
  });

  it('keeps the players on screen when the room goes', () => {
    const { at, open, points } = window();
    const part = open();
    at.session = { ...at.session, room: null, self: null, opponent: null };
    part.refresh();
    expect(points()).toHaveLength(2);
  });

  it('reports the opponent once, and still says so when the window opens again', () => {
    const report = vi.fn<RankedResultDeps['report']>();
    const { open } = window({ report });
    const copy = messages().ranking.report;
    const [button] = open().aside;
    expect(button?.textContent).toBe(copy.open);
    button?.click();
    const [match, player, sent] = report.mock.lastCall ?? [];
    expect([match, player]).toEqual(['m1', { id: 'account-Bjorn', name: 'Bjorn' }]);
    sent?.();
    const [again] = open().aside;
    expect(again?.textContent).toBe(copy.sent);
    again?.click();
    expect(report).toHaveBeenCalledOnce();
  });

  it('reports nobody while it knows no opponent', () => {
    const { at, open } = window();
    at.session = { ...at.session, room: null, self: null, opponent: null };
    const part = open();
    expect(part.aside.map(({ hidden }) => hidden)).toEqual([true]);
    at.session = { ...at.session, result: rated };
    part.refresh();
    expect(part.aside.map(({ hidden }) => hidden)).toEqual([false]);
  });
});
