import { parseRecording, RANKED_PAUSES, type RecordedSession, TICK_MS } from '@open-northland/net-protocol';
import { describe, expect, it } from 'vitest';
import { AWAY_ALLOWANCE_MS, COUNTDOWN_MS, EARLY_EXIT_MS } from '../../../src/relay/ranked/judge/limits.js';
import {
  ackThrough,
  type MessageStage,
  type Peer,
  seatCommand,
  TOKEN_A,
} from '../../support/message-stage.js';
import { rankedView, refusal, sendSetup, settingUpRoom } from '../../support/ranked-room.js';

/** The ranked room from its start on, message by message: what the judge says reaches the room. */

const LOADED = { kind: 'loaded', tick: 0, world: 0 } as const;

/** Move the clock with the peers answering pings and keeping up with every frame. */
function play(s: Pick<MessageStage, 'advance'>, peers: readonly Peer[], ms: number): void {
  for (let elapsed = 0; elapsed < ms; elapsed += TICK_MS) {
    s.advance(TICK_MS);
    for (const peer of peers) {
      const ping = peer.last('ping');
      if (ping !== undefined) peer.send({ kind: 'pong', t: ping.t });
      const acked = peer.handle.member?.ackedTick ?? 0;
      ackThrough(peer, acked + 1, peer.last('frame')?.tick ?? 0);
    }
  }
}

function loadedMatch() {
  const room = settingUpRoom({ mapId: 'zatoka' });
  room.a.send({ kind: 'chat', text: 'glhf' });
  for (const peer of [room.a, room.b]) sendSetup(peer);
  for (const peer of [room.a, room.b]) peer.send(LOADED);
  return room;
}

function runningMatch() {
  const room = loadedMatch();
  play(room, [room.a, room.b], COUNTDOWN_MS + TICK_MS);
  return room;
}

function matchUnderWay() {
  const room = runningMatch();
  play(room, [room.a, room.b], EARLY_EXIT_MS);
  return room;
}

describe('a ranked match in its room', () => {
  it('tells the host of its start when the clock first runs, not before', () => {
    const { a, b, host, advance } = loadedMatch();
    advance(TICK_MS);
    expect(a.last('countdown')).toEqual({ kind: 'countdown', ms: COUNTDOWN_MS, cause: 'start' });
    expect(host.matches).toEqual([]);
    a.send(seatCommand(0));
    expect(refusal(a)).toEqual({ code: 'gamePaused' });
    play({ advance }, [a, b], COUNTDOWN_MS);
    expect(host.matches).toEqual([
      expect.objectContaining({
        mapId: 'zatoka',
        players: [
          expect.objectContaining({ account: 'account-ania', seat: 0 }),
          expect.objectContaining({ account: 'account-bjorn', seat: 1 }),
        ],
      }),
    ]);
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

  it('is decided by a resignation, once, for the room, the host and whoever comes back', () => {
    const s = matchUnderWay();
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
    expect(s.introduce(TOKEN_A, 'Ania').of('rankedDecided')).toEqual([decided]);
    s.b.send({ kind: 'leaveRoom' });
    s.relay.stop();
    expect(s.host.outcomes).toEqual([
      [match?.matchId, expect.objectContaining({ winner: 'account-ania', reason: 'resigned' })],
    ]);
  });

  it('tells its players what the accounts server made of it, and again to one who comes back', () => {
    const s = matchUnderWay();
    s.b.send({ kind: 'resign' });
    const matchId = s.host.matches[0]?.matchId ?? '';
    s.relay.rankedResult('another-match', { state: 'unrated', changes: [] });
    s.relay.rankedResult(matchId, { state: 'pending', changes: [] });
    expect(s.a.of('rankedResult')).toEqual([{ kind: 'rankedResult', matchId, state: 'pending' }]);
    const change = { account: 'account-ania', before: 1500, after: 1590, place: 1, placeBefore: null };
    s.relay.rankedResult(matchId, { state: 'rated', changes: [change] });
    const rated = { kind: 'rankedResult', matchId, state: 'rated', changes: [{ ...change, nick: 'Ania' }] };
    expect(s.b.last('rankedResult')).toEqual(rated);
    s.relay.disconnect(s.a.handle);
    expect(s.introduce(TOKEN_A, 'Ania').of('rankedResult')).toEqual([rated]);
  });

  it('outlasts a player who leaves an absent opponent, and the room with it', () => {
    const s = matchUnderWay();
    s.relay.disconnect(s.a.handle);
    play(s, [s.b], TICK_MS);
    s.b.send({ kind: 'leaveRoom' });
    expect(s.b.of('kicked')).toEqual([]);
    expect(s.host.outcomes).toEqual([]);
    play(s, [], AWAY_ALLOWANCE_MS);
    expect(s.host.outcomes).toEqual([
      [expect.any(String), expect.objectContaining({ winner: 'account-bjorn', reason: 'absent' })],
    ]);
  });

  it('ends without a result when the relay stops', () => {
    const s = matchUnderWay();
    s.relay.stop();
    expect(s.a.last('rankedDecided')).toMatchObject({ winner: null, reason: 'server' });
    expect(s.host.outcomes).toEqual([
      [expect.any(String), expect.objectContaining({ winner: null, reason: 'server' })],
    ]);
  });

  it('is recorded with the chat of the room, from before its start on', () => {
    const { a, b, host, ...s } = matchUnderWay();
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
