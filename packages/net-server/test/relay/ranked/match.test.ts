import {
  parseRecording,
  RANKED_AWAY_ALLOWANCE_MS,
  RANKED_COUNTDOWN_MS,
  RANKED_LOADING_ALLOWANCE_MS,
  RANKED_PAUSES,
  type RecordedSession,
  TICK_MS,
} from '@open-northland/net-protocol';
import { describe, expect, it } from 'vitest';
import { HALL_REFRESH_MS } from '../../../src/relay/relay.js';
import { LOADING_STALL_MS } from '../../../src/relay/room/room.js';
import { seatCommand, TOKEN_A, TOKEN_B } from '../../support/message-stage.js';
import { loadedMatch, longMatch, play, runningMatch, startedMatch } from '../../support/ranked-match.js';
import { rankedView, refusal } from '../../support/ranked-room.js';

/** The ranked room from its start on, message by message: what the judge says reaches the room. */

describe('a ranked match in its room', () => {
  it('stands for the host before its players learn where they play', () => {
    const { a, host } = startedMatch();
    expect(host.matches).toEqual([
      expect.objectContaining({
        matchId: a.last('rankedStart')?.matchId,
        mapId: 'zatoka',
        players: [
          expect.objectContaining({ account: 'account-ania', seat: 0 }),
          expect.objectContaining({ account: 'account-bjorn', seat: 1 }),
        ],
      }),
    ]);
  });

  it.each([
    { when: 'while the game loads', until: startedMatch, how: 'leaveRoom', reason: 'left' },
    { when: 'while the game loads', until: startedMatch, how: 'resign', reason: 'resigned' },
    { when: 'in the countdown', until: loadedMatch, how: 'leaveRoom', reason: 'left' },
    { when: 'in the countdown', until: loadedMatch, how: 'resign', reason: 'resigned' },
  ] as const)('is lost by a $how $when, and its room stays for the chat', ({ until, how, reason }) => {
    const s = until();
    s.a.send({ kind: how });
    expect(s.host.outcomes).toEqual([
      [
        s.host.matches[0]?.matchId,
        expect.objectContaining({ winner: 'account-bjorn', reason, tick: 0, hash: null, review: false }),
      ],
    ]);
    // Bjorn's world never comes, and nothing asks for it any more.
    play(s, [s.b], RANKED_LOADING_ALLOWANCE_MS + LOADING_STALL_MS);
    expect(s.b.last('rankedDecided')).toMatchObject({ winner: 'Bjorn', reason });
    expect([s.b.of('error'), s.b.of('left')]).toEqual([[], []]);
    expect(rankedView(s.b)).toMatchObject({
      phase: 'decided',
      players: [{ nick: 'Ania', inside: how === 'resign' }, { nick: 'Bjorn' }],
    });
    s.b.send({ kind: 'chat', text: 'gg' });
    expect(s.b.last('chat')).toMatchObject({ from: 'Bjorn', text: 'gg' });
  });

  it('is won over a player whose link broke while the game loads and who stays away', () => {
    const s = startedMatch();
    s.a.send({ kind: 'loaded', tick: 0, world: 0 });
    s.relay.disconnect(s.b.handle);
    play(s, [s.a], TICK_MS);
    expect(s.a.last('absence')).toMatchObject({
      nick: 'Bjorn',
      allowanceMs: RANKED_AWAY_ALLOWANCE_MS,
      claimable: false,
    });
    play(s, [s.a], RANKED_AWAY_ALLOWANCE_MS);
    expect(s.a.last('absence')).toMatchObject({ nick: 'Bjorn', claimable: true });
    s.a.send({ kind: 'claimWin' });
    expect(s.a.last('rankedDecided')).toMatchObject({ winner: 'Ania', reason: 'absent' });
    expect(s.host.outcomes).toEqual([
      [expect.any(String), expect.objectContaining({ winner: 'account-ania', reason: 'absent', tick: 0 })],
    ]);
  });

  it('is won over a player who takes the seat over from another tab and never loads there', () => {
    const s = startedMatch();
    s.a.send({ kind: 'loaded', tick: 0, world: 0 });
    const tab = s.introduce(TOKEN_B, 'Bjorn');
    expect(s.b.last('error')?.reason).toEqual({ code: 'replaced' });
    play(s, [s.a, tab], TICK_MS);
    expect(s.a.last('absence')).toMatchObject({
      nick: 'Bjorn',
      allowanceMs: RANKED_LOADING_ALLOWANCE_MS,
      claimable: false,
    });
    play(s, [s.a, tab], RANKED_LOADING_ALLOWANCE_MS);
    s.a.send({ kind: 'claimWin' });
    expect(s.host.outcomes).toEqual([
      [expect.any(String), expect.objectContaining({ winner: 'account-ania', reason: 'absent', tick: 0 })],
    ]);
  });

  it('ends without a result when a load stands still, and keeps its room', () => {
    const s = startedMatch();
    s.a.send({ kind: 'loaded', tick: 0, world: 0 });
    play(s, [s.a, s.b], LOADING_STALL_MS + TICK_MS);
    expect(s.host.outcomes).toEqual([
      [expect.any(String), expect.objectContaining({ winner: null, reason: 'aborted' })],
    ]);
    play(s, [s.a, s.b], LOADING_STALL_MS);
    for (const peer of [s.a, s.b]) {
      expect(peer.last('rankedDecided')).toMatchObject({ winner: null, reason: 'aborted' });
      expect([peer.of('error'), peer.of('left')]).toEqual([[], []]);
    }
  });

  it('blames nobody when one client invents the tick its fresh world stands on', () => {
    const s = startedMatch();
    s.b.send({ kind: 'loaded', tick: 5, world: 0 });
    s.a.send({ kind: 'loaded', tick: 0, world: 0 });
    expect(refusal(s.a)).toEqual({ code: 'worldTickMismatch', tick: 5 });
    expect(s.host.outcomes).toEqual([
      [expect.any(String), expect.objectContaining({ winner: null, reason: 'aborted' })],
    ]);
  });

  it('counts down once both have loaded, and takes no order before its clock runs', () => {
    const { a, advance } = loadedMatch();
    advance(TICK_MS);
    expect(a.last('countdown')).toEqual({ kind: 'countdown', ms: RANKED_COUNTDOWN_MS, cause: 'start' });
    a.send(seatCommand(0));
    expect(refusal(a)).toEqual({ code: 'gamePaused' });
  });

  it('counts the pauses in its view, and lets nobody touch how fast it plays', () => {
    const { a, b } = runningMatch();
    a.send({ kind: 'clock', paused: true });
    b.send({ kind: 'clock', paused: false });
    expect(rankedView(b).players.map(({ pausesLeft }) => pausesLeft)).toEqual([
      RANKED_PAUSES - 1,
      RANKED_PAUSES,
    ]);
    b.send({ kind: 'responsiveness', mode: 'smooth' });
    expect(refusal(b)).toEqual({ code: 'rankedFixed' });
  });

  it('gives nobody what a save needs', () => {
    const { a } = runningMatch();
    a.send({ kind: 'saveOrders', id: 7, tick: 1, world: 0 });
    expect(a.last('rejected')).toEqual({
      kind: 'rejected',
      of: 'saveOrders',
      reason: { code: 'rankedFixed' },
      requestId: 7,
    });
    expect(a.of('saveOrders')).toEqual([]);
  });

  it('takes a world only from a player it asked for one', () => {
    const { a, b, relay, introduce } = longMatch();
    const { ackedTick: tick } = a.handle.member ?? { ackedTick: 0 };
    const upload = { kind: 'blob', type: 'snapshot', world: 0, to: null, tick, bytes: 'YQ==' };
    a.send(upload);
    expect(a.of('rejected')).toEqual([]);
    relay.disconnect(b.handle);
    const back = introduce(TOKEN_B, 'Bjorn');
    back.send({ kind: 'loaded', tick: null });
    expect(back.of('blob')).toEqual([]);
    a.send(upload);
    expect(back.of('blob')).toHaveLength(1);
  });

  it('is decided by a resignation, once, for the room, the host and whoever comes back', () => {
    const s = runningMatch();
    s.a.send({ kind: 'claimWin' });
    expect(refusal(s.a)).toEqual({ code: 'winNotOffered' });
    s.b.send({ kind: 'resign' });
    const [match] = s.host.matches;
    const decided = {
      kind: 'rankedDecided',
      winner: 'Ania',
      reason: 'resigned',
      matchId: match?.matchId ?? '',
    };
    expect(s.a.of('rankedDecided')).toEqual([decided]);
    s.advance(TICK_MS);
    expect(rankedView(s.a).phase).toBe('decided');
    s.relay.disconnect(s.a.handle);
    // Nobody rebuilds the world of a decided match, so no `start` asks for one.
    const back = s.introduce(TOKEN_A, 'Ania').sent.map(({ kind }) => kind);
    expect(back.filter((kind) => kind.startsWith('ranked') || kind === 'room' || kind === 'start')).toEqual([
      'room',
      'rankedStart',
      'rankedDecided',
    ]);
    s.b.send({ kind: 'leaveRoom' });
    s.relay.stop();
    expect(s.host.outcomes).toEqual([
      [match?.matchId, expect.objectContaining({ winner: 'account-ania', reason: 'resigned' })],
    ]);
  });

  it('outlasts a player who leaves an absent opponent, and the room with it', () => {
    const s = runningMatch();
    s.relay.disconnect(s.a.handle);
    play(s, [s.b], TICK_MS);
    s.b.send({ kind: 'leaveRoom' });
    expect(s.b.of('kicked')).toEqual([]);
    expect(s.host.outcomes).toEqual([]);
    play(s, [], RANKED_AWAY_ALLOWANCE_MS);
    expect(s.b.last('rankedDecided')).toMatchObject({ winner: 'Bjorn', reason: 'absent' });
    expect(s.host.outcomes).toEqual([
      [expect.any(String), expect.objectContaining({ winner: 'account-bjorn', reason: 'absent' })],
    ]);
  });

  it('calls a player who comes back by the account’s name, also once it leaves', () => {
    const s = runningMatch();
    s.relay.disconnect(s.a.handle);
    const back = s.introduce(TOKEN_A, 'Mewa');
    expect(back.last('welcome')?.nick).toBe('Ania');
    back.send({ kind: 'leaveRoom' });
    s.advance(HALL_REFRESH_MS);
    expect(back.last('presence')?.online).toContainEqual({ nick: 'Ania', room: null });
  });

  it('ends without a result when the relay stops', () => {
    const s = runningMatch();
    s.relay.stop();
    expect(s.a.last('rankedDecided')).toMatchObject({ winner: null, reason: 'server' });
    expect(s.host.outcomes).toEqual([
      [expect.any(String), expect.objectContaining({ winner: null, reason: 'server' })],
    ]);
  });

  it('is recorded with the chat of the room, from before its start on', () => {
    const { a, b, host, ...s } = runningMatch();
    a.send(seatCommand(0));
    play(s, [a, b], 2 * TICK_MS);
    b.send({ kind: 'chat', text: 'gg' });
    b.send({ kind: 'leaveRoom' });
    const text = host.lines.map(([, line]) => line).join('');
    const { header, entries, footer } = parseRecording(text, (session) => session as RecordedSession);
    expect(header).toMatchObject({
      match: host.matches[0]?.matchId,
      session: { duel: true },
      players: [
        { nick: 'Ania', account: 'account-ania' },
        { nick: 'Bjorn', account: 'account-bjorn' },
      ],
    });
    // The first load waited for the second one.
    expect(entries.filter(({ kind }) => kind !== 'wait')).toEqual([
      expect.objectContaining({ kind: 'chat', from: 'Ania', text: 'glhf', tick: null }),
      expect.objectContaining({ kind: 'frame' }),
      expect.objectContaining({ kind: 'chat', from: 'Bjorn', text: 'gg' }),
    ]);
    expect(footer).toMatchObject({ hash: null, outcome: { winner: 'account-ania', reason: 'left' } });
  });
});
