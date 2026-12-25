// @vitest-environment jsdom
import { formatMessage, messages } from '@open-northland/i18n';
import type { ClockState, RankedSession } from '@open-northland/net-client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { isolated } from '../../../../src/hud/ranked/model.js';
import { mountRankedMatch, type RankedMatchSource } from '../../../../src/view/net/ranked/index.js';
import { rankedPlayer, rankedSession } from '../../../hud/ranked/session.js';

afterEach(() => document.body.replaceChildren());

function match(session: RankedSession = rankedSession()) {
  const at = {
    now: 10_000,
    session,
    clock: { kind: 'clock', tick: 9, speed: 3, paused: false, by: null, governed: null } as ClockState,
    clockHeld: false,
    linkLost: false,
    worldEnded: false,
    worldRan: true,
    behindTicks: 0,
    slowNick: null as string | null,
    loads: false,
  };
  const none = vi.fn();
  const source: RankedMatchSource = {
    nick: 'Ania',
    session: () => at.session,
    clock: () => at.clock,
    clockHeld: () => at.clockHeld,
    slowNick: () => at.slowNick,
    loads: () => at.loads,
    behindTicks: () => at.behindTicks,
    now: () => at.now,
    linkClosed: () => false,
    speed: 3,
    season: () => null,
    chat: () => [],
    say: none,
    openRanking: none,
    openProfile: none,
    openMatch: none,
    resume: none,
    resign: vi.fn(),
    claimWin: none,
    keepWaiting: none,
    playReplay: none,
  };
  const heard = { cue: vi.fn(), toMenu: vi.fn(), decided: vi.fn() };
  const ranked = mountRankedMatch({
    source,
    plane: document.body,
    cue: heard.cue,
    linkLost: () => at.linkLost,
    worldEnded: () => at.worldEnded,
    watchReplay: async () => null,
    worldRan: () => at.worldRan,
    colourOf: () => '#000000',
    toMenu: heard.toMenu,
    onDecided: heard.decided,
    resultOpen: () => false,
    showResult: none,
    setPauseNote: none,
  });
  const frame = (ms = 1000) => {
    at.now += ms;
    ranked.frame();
  };
  const notices = () => document.querySelectorAll('.on-centre-notice').length;
  return { at, ranked, source, heard, frame, notices };
}

describe('a ranked match in the running game', () => {
  it('refuses orders while it is paused, and says so only now and then', () => {
    const { at, ranked, notices } = match();
    expect([ranked.refusesOrder(), notices()]).toEqual([false, 0]);
    at.clock = { ...at.clock, paused: true };
    expect([ranked.refusesOrder(), notices()]).toEqual([true, 1]);
    const first = document.querySelector('.on-centre-notice');
    expect(ranked.refusesOrder()).toBe(true);
    expect(document.querySelector('.on-centre-notice')).toBe(first);
    at.now += 60_000;
    ranked.refusesOrder();
    expect(document.querySelector('.on-centre-notice')).not.toBe(first);
  });

  it('refuses orders while it waits for a player', () => {
    const { at, ranked, notices } = match();
    at.clockHeld = true;
    expect([ranked.ordersWait(), ranked.refusesOrder(), notices()]).toEqual([true, true, 1]);
  });

  it('keeps its speed, lets anybody resume, and pauses while a pause is left', () => {
    const { at, ranked } = match();
    expect(['speed', 'resume', 'pause'].map((change) => ranked.refusesSpeed(change as 'pause'))).toEqual([
      true,
      false,
      false,
    ]);
    at.session = rankedSession(
      {},
      { players: [rankedPlayer('Ania', { pausesLeft: 0 }), rankedPlayer('Bjorn')] },
    );
    expect([ranked.refusesSpeed('pause'), ranked.refusesSpeed('resume')]).toEqual([true, false]);
  });

  it('resigns on the way out, and leaves without a question once the match is decided', () => {
    const { at, ranked, source, heard } = match();
    expect(ranked.wayOut.ask()?.message).toContain('16');
    ranked.wayOut.go();
    expect([source.resign, heard.toMenu].map((run) => vi.mocked(run).mock.calls.length)).toEqual([1, 0]);
    at.session = rankedSession({ decided: { matchId: 'm1', winner: 'Bjorn', reason: 'resigned' } });
    expect(ranked.wayOut.ask()).toBeNull();
    ranked.wayOut.go();
    expect(heard.toMenu).toHaveBeenCalled();
  });

  it('shows the result once: at once after a resignation, after the world’s end in a match played out', () => {
    const result = { matchId: 'm1', state: 'pending' } as const;
    const resigned = match(
      rankedSession({ decided: { matchId: 'm1', winner: 'Ania', reason: 'resigned' }, result }),
    );
    resigned.frame();
    resigned.frame();
    expect(resigned.heard.decided.mock.calls).toEqual([['victory']]);

    const played = match(
      rankedSession({ decided: { matchId: 'm1', winner: 'Bjorn', reason: 'map' }, result }),
    );
    played.frame();
    expect(played.heard.decided).not.toHaveBeenCalled();
    played.at.worldEnded = true;
    played.frame();
    expect(played.heard.decided.mock.calls).toEqual([['defeat']]);
  });

  it('announces no win that the server is still to check', () => {
    const decided = { matchId: 'm1', winner: 'Ania', reason: 'absent' } as const;
    const doubted = match(rankedSession({ decided }));
    doubted.frame(100);
    expect(doubted.heard.decided).not.toHaveBeenCalled();
    doubted.at.session = rankedSession({ decided, result: { matchId: 'm1', state: 'review' } });
    doubted.frame(100);
    expect(doubted.heard.decided.mock.calls).toEqual([['undecided']]);

    const untold = match(rankedSession({ decided }));
    untold.frame(100);
    untold.frame(2000);
    expect(untold.heard.decided.mock.calls).toEqual([['victory']]);
  });

  it('shows the result of a world that never reaches the end the relay told', () => {
    const { frame, heard } = match(
      rankedSession({ decided: { matchId: 'm1', winner: 'Bjorn', reason: 'map' } }),
    );
    frame();
    frame(60_000);
    expect(heard.decided).toHaveBeenCalled();
  });

  it('tells an opponent who lost the connection from one whose game is catching up', () => {
    const absence = { endsAt: 60_000, claimable: false, autoClaimAt: null };
    const { at, frame } = match(rankedSession({ absence }));
    const title = () => document.querySelector('.on-ranked-banner__title')?.textContent;
    const { away } = messages().rankedGame;
    const named = (template: string) => formatMessage(template, { nick: isolated('Bjorn') });
    frame();
    expect(title()).toBe(named(away.title));
    at.loads = true;
    frame();
    expect(title()).toBe(named(away.loadsTitle));
  });

  it('offers an opponent who gave up no win any more', () => {
    const ownAbsence = { endsAt: 60_000, claimable: false, autoClaimAt: null };
    const players = [rankedPlayer('Ania'), rankedPlayer('Bjorn', { gaveUp: true })];
    const { at, ranked, frame } = match(rankedSession({ ownAbsence }, { players }));
    at.slowNick = 'Ania';
    frame();
    const { opponentLeft } = messages().rankedGame.away;
    expect(document.querySelector('.on-ranked-banner__detail')?.textContent).toBe(opponentLeft);
    expect(ranked.linkLostWait().running).toBe(opponentLeft);
  });

  it('leaves an absence before the start to the card of the start', () => {
    const absence = { endsAt: 60_000, claimable: true, autoClaimAt: null };
    const { at, frame } = match(rankedSession({ absence, countdownOwed: 'start' }));
    const banner = () => document.querySelector<HTMLElement>('.on-ranked-banner');
    frame();
    expect(banner()?.hidden).toBe(true);
    at.session = rankedSession({ absence });
    frame();
    expect(banner()?.hidden).toBe(false);
  });

  it('has a replay to offer once its world ran', () => {
    const decided = { matchId: 'm1', winner: 'Ania', reason: 'left' } as const;
    const { at, ranked } = match(rankedSession({ decided }));
    const names = () => ranked.result.open().actions.map(({ textContent }) => textContent);
    const { watch } = messages().ranking.replay;
    expect(names()).toContain(watch);
    at.worldRan = false;
    expect(names()).not.toContain(watch);
  });

  it('offers no win to a player who gave up while the opponent is away', () => {
    const absence = { endsAt: 60_000, claimable: false, autoClaimAt: null };
    const players = [rankedPlayer('Ania', { gaveUp: true }), rankedPlayer('Bjorn')];
    const { at, frame } = match(rankedSession({ absence }, { players }));
    const { waitsGivenUp } = messages().rankedGame.away;
    const detail = () => document.querySelector('.on-ranked-banner__detail')?.textContent;
    frame();
    expect(detail()).toBe(formatMessage(waitsGivenUp, { nick: isolated('Bjorn'), time: '0:49' }));
    at.session = rankedSession({ absence: { ...absence, claimable: true } }, { players });
    frame();
    expect(document.querySelectorAll('.on-ranked-banner button')).toHaveLength(0);
  });

  it('says nothing of a return to a player whose slow computer was there all the time', () => {
    const { at, frame, notices } = match();
    at.slowNick = 'Ania';
    const own = { endsAt: 60_000, claimable: false, autoClaimAt: null };
    at.session = rankedSession({ ownAbsence: own });
    frame();
    at.slowNick = null;
    at.session = rankedSession();
    frame();
    expect(notices()).toBe(0);
  });

  it('says nothing of a return to a player who never left while their world was replaced', () => {
    const own = { endsAt: 60_000, claimable: false, autoClaimAt: null };
    const { at, frame, notices } = match(rankedSession({ ownAbsence: own, resyncing: true }));
    frame();
    at.session = rankedSession();
    frame();
    expect(notices()).toBe(0);
    at.session = rankedSession({ ownAbsence: own });
    frame();
    at.session = rankedSession();
    frame();
    expect(notices()).toBe(1);
  });

  it('tells a player back in the present how long the match would wait for another absence', () => {
    const { at, frame, notices } = match();
    frame();
    expect(notices()).toBe(0);
    at.linkLost = true;
    frame();
    at.linkLost = false;
    // The relay may be about to say that the match still waits.
    frame(500);
    expect(notices()).toBe(0);
    at.behindTicks = 5000;
    frame();
    expect(notices()).toBe(0);
    at.behindTicks = 0;
    at.session = rankedSession(
      {},
      { players: [rankedPlayer('Ania', { awayLeftMs: 23_400 }), rankedPlayer('Bjorn')] },
    );
    frame();
    expect(document.querySelector('.on-centre-notice')?.textContent).toContain('0:23');
  });

  it('tells a player back with no time left that another absence would cost the match', () => {
    const { at, frame } = match();
    at.linkLost = true;
    frame();
    at.linkLost = false;
    at.session = rankedSession(
      {},
      { players: [rankedPlayer('Ania', { awayLeftMs: 400 }), rankedPlayer('Bjorn')] },
    );
    frame(5000);
    expect(document.querySelector('.on-centre-notice')?.textContent).toContain(
      messages().rankedGame.away.ownNoneLeft,
    );
  });
});
