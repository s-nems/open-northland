import { type GameSession, NO_RULE_OVERRIDES } from '@open-northland/lockstep';
import { RelayState } from '@open-northland/net-client';
import type { RankedPlayerView, RankedRoomView, RoomView, ServerMessage } from '@open-northland/net-protocol';
import { describe, expect, it } from 'vitest';

const player = (nick: string, change: Partial<RankedPlayerView> = {}): RankedPlayerView => ({
  nick,
  inside: true,
  gaveUp: false,
  account: `account-${nick.toLowerCase()}`,
  name: nick,
  rating: 1500,
  games: 0,
  won: 0,
  lost: 0,
  earlyExits: 0,
  ready: false,
  decided: false,
  nationsChosen: true,
  pausesLeft: 3,
  awayLeftMs: 60_000,
  ...change,
});

const RANKED: RankedRoomView = {
  phase: 'open',
  choice: { kind: 'map', mapId: 'wyspa' },
  mapId: 'wyspa',
  mapPool: ['wyspa', 'zatoka', 'brody'],
  nationPool: [1, 2],
  vetoes: 1,
  endsInMs: null,
  earlyExitMs: null,
  players: [player('Ania'), player('Bjorn')],
  stakes: null,
  setback: null,
};

function room(change: Partial<RankedRoomView> = {}, id = 'a1'): ServerMessage {
  const view: RoomView = {
    id,
    state: change.phase === 'playing' ? 'running' : 'lobby',
    creator: 'Ania',
    settings: {
      name: 'Wieczorem',
      world: { kind: 'map', mapId: 'wyspa' },
      seed: 0,
      rules: NO_RULE_OVERRIDES,
      speed: 3,
    },
    mapRevision: 0,
    locked: false,
    seats: [],
    members: [],
    ranked: { ...RANKED, ...change },
  };
  return { kind: 'room', room: view };
}

const reveal = (matchId: string): ServerMessage => ({
  kind: 'rankedStart',
  matchId,
  mapId: 'wyspa',
  players: [
    { nick: 'Ania', seat: 0, nation: 1 },
    { nick: 'Bjorn', seat: 1, nation: 2 },
  ],
});
const decided = (matchId: string, winner: string | null = 'Bjorn'): ServerMessage => ({
  kind: 'rankedDecided',
  matchId,
  winner,
  reason: 'resigned',
});
const absence = (nick: string, change = {}): ServerMessage => ({
  kind: 'absence',
  nick,
  allowanceMs: 40_000,
  claimable: false,
  autoClaimMs: null,
  early: false,
  ...change,
});
const waiting = (...nicks: readonly string[]): ServerMessage => ({
  kind: 'waiting',
  for: nicks.map((nick) => ({ nick, reason: 'gone', voteAfterMs: 0 })),
});
/** The next tick the clock runs, as `clock` tells it. */
const NEXT_TICK = 9;
const frame = (tick = NEXT_TICK): ServerMessage => ({ kind: 'frame', tick, commands: [] });
const clock = (paused: boolean): ServerMessage => ({
  kind: 'clock',
  tick: NEXT_TICK,
  speed: 3,
  paused,
  by: null,
  governed: null,
});

/** Bjorn's client, on a clock that stands at `at`. */
function bjorn(...messages: readonly ServerMessage[]) {
  const time = { at: 1000 };
  const state = new RelayState('Bjorn', () => time.at);
  const hear = (...heard: readonly ServerMessage[]) => {
    for (const message of heard) state.apply(message);
    return state.ranked;
  };
  hear(...messages);
  return { state, time, hear };
}

const matchUnderWay = () => bjorn(room(), reveal('m1'), room({ phase: 'playing' }));

describe('the ranked session a client reads', () => {
  it('tells the players apart and when the phase ends on the reader’s own clock', () => {
    const { hear, time } = bjorn(room({ players: [player('Bjorn')] }));
    expect(hear().opponent).toBeNull();
    time.at = 5000;
    expect(hear(room({ phase: 'veto', endsInMs: 30_000 }))).toMatchObject({
      self: { nick: 'Bjorn' },
      opponent: { nick: 'Ania' },
      phaseEndsAt: 35_000,
    });
  });

  it('knows until when giving up ends the match without a result', () => {
    const { hear, time } = matchUnderWay();
    time.at = 5000;
    expect(hear(room({ phase: 'playing', earlyExitMs: 180_000 })).earlyExitUntil).toBe(185_000);
    expect(hear(room({ phase: 'decided' })).earlyExitUntil).toBeNull();
  });

  it('counts down until a pause or somebody’s absence stops it', () => {
    const { hear } = matchUnderWay();
    const countdown: ServerMessage = { kind: 'countdown', ms: 5000, cause: 'resume' };
    expect(hear(countdown).countdown).toEqual({ cause: 'resume', endsAt: 6000 });
    expect(hear(waiting(), clock(false)).countdown).not.toBeNull();
    expect(hear(waiting('Ania')).countdown).toBeNull();
    expect(hear(countdown, clock(true)).countdown).toBeNull();
  });

  it('knows of a countdown the clock still owes until it ran out, whoever stops it', () => {
    const { state, time, hear } = matchUnderWay();
    const countdown = (cause: 'start' | 'resume'): ServerMessage => ({ kind: 'countdown', ms: 5000, cause });
    expect(hear().countdownOwed).toBe('start');
    expect(hear(countdown('start'), waiting('Ania'))).toMatchObject({
      countdown: null,
      countdownOwed: 'start',
    });
    hear(countdown('start'));
    time.at += 5000;
    expect(hear(waiting('Ania')).countdownOwed).toBeNull();

    expect(hear(clock(true), clock(false), waiting('Ania')).countdownOwed).toBe('resume');
    hear(countdown('resume'));
    time.at += 5000;
    state.linkLost();
    expect(state.ranked.countdownOwed).toBeNull();
    expect(hear(reveal('m1'), clock(false)).countdownOwed).toBeNull();
  });

  it('takes a new tick for the end of a countdown nobody ended in words', () => {
    const { hear } = matchUnderWay();
    const countdown: ServerMessage = { kind: 'countdown', ms: 5000, cause: 'resume' };
    // The opponent drops in the moment the countdown runs out, and is back in a blink.
    expect(hear(clock(false), countdown, waiting('Ania'), waiting()).countdownOwed).toBe('resume');
    // The ticks a client missed say nothing of the clock now, nor does one while it waits for somebody.
    expect(hear(frame(NEXT_TICK - 1)).countdownOwed).toBe('resume');
    expect(hear(waiting('Ania'), frame()).countdownOwed).toBe('resume');
    expect(hear(waiting(), frame()).countdownOwed).toBeNull();
    // A crawling clock runs, too.
    hear(countdown, {
      kind: 'waiting',
      for: [{ nick: 'Ania', reason: 'slow', voteAfterMs: 1, crawls: true }],
    });
    expect(hear(absence('Ania'), frame())).toMatchObject({ countdown: null, countdownOwed: null });
    expect(hear().absence).not.toBeNull();
  });

  it('shows whose absence the match waits out, until that player is back', () => {
    const { hear } = matchUnderWay();
    expect(hear(waiting('Ania'), absence('Ania')).absence).toEqual({
      endsAt: 41_000,
      claimable: false,
      autoClaimAt: null,
      early: false,
    });
    hear(waiting('Ania', 'Bjorn'), absence('Bjorn'));
    expect(hear(absence('Ania', { allowanceMs: 0, claimable: true, autoClaimMs: 60_000 }))).toMatchObject({
      absence: { claimable: true, autoClaimAt: 61_000 },
      ownAbsence: { endsAt: 41_000 },
    });
    expect(hear(waiting('Bjorn'))).toMatchObject({ absence: null, ownAbsence: { endsAt: 41_000 } });
    expect(hear(clock(true)).ownAbsence).toBeNull();
  });

  it('knows a world being replaced from an absence, until the clock runs on', () => {
    const { state, hear } = matchUnderWay();
    const desync: ServerMessage = { kind: 'desync', tick: 5, reference: 'Ania', domains: ['entities'] };
    const awaited = (reason: 'resync' | 'loading' | 'silent'): ServerMessage => ({
      kind: 'waiting',
      for: [{ nick: 'Bjorn', reason, voteAfterMs: 0 }],
    });
    hear(clock(false), desync, awaited('resync'), absence('Bjorn'));
    // The copy came, and the world is built from it.
    expect(hear(awaited('loading'))).toMatchObject({ resyncing: true, ownAbsence: { endsAt: 41_000 } });
    expect(hear(waiting(), frame())).toMatchObject({ resyncing: false, ownAbsence: null });

    expect(hear(desync, awaited('silent')).resyncing).toBe(false);
    hear(desync);
    state.linkLost();
    expect(state.ranked.resyncing).toBe(false);
  });

  it('forgets whom the match waited for with the link, as the relay says it again', () => {
    const { state, hear } = matchUnderWay();
    hear(waiting('Ania'), absence('Ania'));
    state.linkLost();
    expect(state.ranked).toMatchObject({
      absence: null,
      reveal: { matchId: 'm1' },
      room: { phase: 'playing' },
    });
  });

  it('keeps how the match ended outside its room, until the next one is revealed', () => {
    const { hear } = matchUnderWay();
    hear(decided('m1'), { kind: 'rankedResult', matchId: 'm1', state: 'pending' }, { kind: 'left' });
    const ended = { decided: { matchId: 'm1', winner: 'Bjorn' }, result: { state: 'pending' } };
    expect(hear()).toMatchObject({ room: null, reveal: { matchId: 'm1' }, ...ended });
    expect(hear(room({}, 'b2'))).toMatchObject({ room: { phase: 'open' }, ...ended });
    expect(hear(reveal('m2'))).toMatchObject({ reveal: { matchId: 'm2' }, decided: null, result: null });
  });

  it('never takes one match’s end or points for another’s', () => {
    const { hear } = matchUnderWay();
    expect(hear(decided('m0')).decided).toBeNull();
    hear({ kind: 'rankedResult', matchId: 'm0', state: 'unrated' });
    expect(hear(decided('m1'))).toMatchObject({ decided: { matchId: 'm1' }, result: null });
  });

  it('has nothing to say in a game that is not ranked', () => {
    const { hear } = matchUnderWay();
    const session: GameSession = {
      world: { kind: 'map', mapId: 'wyspa' },
      seed: 1,
      seats: [],
      localSeat: 'observer',
      rules: NO_RULE_OVERRIDES,
      speed: 1,
    };
    hear(decided('m1'), { kind: 'left' });
    expect(hear({ kind: 'start', session, snapshotTick: null })).toMatchObject({
      reveal: null,
      decided: null,
    });
  });

  it('goes on in another room without the game of the one before', () => {
    const { state, hear } = matchUnderWay();
    hear({ kind: 'chat', from: 'Ania', text: 'gg', at: 1, tick: 9 }, clock(false), decided('m1'));
    hear(room({}, 'b2'));
    expect([state.chat, state.clockState, state.room?.id]).toEqual([[], null, 'b2']);
  });
});
