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
    { nick: 'Ania', account: 'account-Ania', before: 1500, after: 1514, place: 2, placeBefore: 3 },
    { nick: 'Bjorn', account: 'account-Bjorn', before: 1500, after: 1487, place: 5, placeBefore: 5 },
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
    chat: () => [],
    say: vi.fn(),
    watchReplay: null,
    openRanking: vi.fn(),
    openProfile: vi.fn(),
    openMatch: vi.fn(),
    ...over,
  };
  const source = rankedResultSource(deps);
  const open = () => {
    const part = source.open();
    document.body.replaceChildren(part.players, part.words, ...part.actions, ...part.aside);
    return part;
  };
  const texts = (part: string) =>
    [...document.querySelectorAll(`.on-ranked-result__${part}`)].map((node) => node.textContent);
  const points = () => texts('points');
  const standings = () => texts('standing');
  /** Whether a word to the opponent can still be written. */
  const writes = () => document.querySelector<HTMLElement>('.on-ranked-reply')?.hidden === false;
  return { at, deps, open, points, standings, writes };
}

describe('the result of a ranked match', () => {
  it('fills the points in by itself once the server counted them', () => {
    const { at, open, points, standings } = window();
    const { counting, pending, later, place, placeMoved } = messages().rankedGame.result;
    const part = open();
    expect([part.outcome(), points()]).toEqual(['victory', ['1500', '1500']]);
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
      formatMessage(place, { place: '5' }),
    ]);
  });

  it('names each player’s nation, as the start revealed it', () => {
    window().open();
    const about = [...document.querySelectorAll('.on-ranked-result__about')].map((node) => node.textContent);
    expect(about).toEqual([`${messages().rankedGame.result.you} · ${tribeName(1)}`, tribeName(2)]);
  });

  it('opens on the newest words of the chat once the window shows, and follows them', () => {
    const HEIGHT = 142;
    const layout = { shown: false };
    const height = () => (layout.shown ? HEIGHT : 0);
    vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(height);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(height);
    const said = [{ from: 'Bjorn', text: 'Good luck' }];
    const { open } = window({ chat: () => said });
    const part = open();
    part.refresh();
    layout.shown = true;
    part.refresh();
    const log = document.querySelector('.on-ranked-words__log');
    expect(log?.scrollTop).toBe(HEIGHT);
    // A player who scrolled back up stays there until somebody speaks.
    if (log !== null) log.scrollTop = 0;
    part.refresh();
    expect(log?.scrollTop).toBe(0);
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

  it('ends the chat with the opponent’s leaving, and says so', () => {
    const { at, open, writes } = window();
    const part = open();
    const gone = formatMessage(messages().rankedGame.result.gone, { nick: '\u2068Bjorn\u2069' });
    expect(document.body.textContent).not.toContain(gone);
    expect(writes()).toBe(true);
    at.session = rankedSession({ decided }, room({ inside: false }));
    part.refresh();
    expect(document.body.textContent).toContain(gone);
    expect(writes()).toBe(false);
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

  it('keeps the players on screen when the room goes, but takes no more words for it', () => {
    const { at, open, points, writes } = window();
    const part = open();
    at.session = { ...at.session, room: null, self: null, opponent: null };
    part.refresh();
    expect(points()).toHaveLength(2);
    expect(writes()).toBe(false);
  });

  it('takes no more words once the relay is gone for good', () => {
    const { at, open, writes } = window();
    const part = open();
    at.linkClosed = true;
    part.refresh();
    expect(writes()).toBe(false);
  });

  it('gives up words begun with Escape, and leaves an empty field’s Escape to the window', () => {
    window().open();
    const input = document.querySelector('input');
    const heard = vi.fn();
    document.body.addEventListener('keydown', heard, { once: true });
    const press = () => input?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    if (input !== null) input.value = 'Good ga';
    press();
    expect([input?.value, heard.mock.calls.length]).toEqual(['', 0]);
    press();
    expect(heard).toHaveBeenCalledOnce();
  });
});
