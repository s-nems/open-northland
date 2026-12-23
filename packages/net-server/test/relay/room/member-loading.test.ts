import { TICK_MS } from '@open-northland/net-protocol';
import { describe, expect, it } from 'vitest';
import { LOAD_VIEW_INTERVAL_MS, LOADING_STALL_MS, SILENT_AFTER_MS } from '../../../src/index.js';
import {
  roomOfThreeStarting,
  SEATS,
  SETTINGS,
  stage,
  startingRoom,
  TOKEN_A,
  TOKEN_B,
} from '../../support/message-stage.js';

/** The boot progress each client reports before its world loads, as the room view shows it. */

const HALFWAY = 50;
const NEARLY = 90;

describe('member boot progress', () => {
  it('shows what each member reported until its world loads, while the clock waits', () => {
    const s = startingRoom();
    s.a.send({ kind: 'loading', progress: NEARLY });
    s.b.send({ kind: 'loading', progress: HALFWAY });
    s.advance(LOAD_VIEW_INTERVAL_MS);
    const progress = () => s.a.last('room')?.room.members.map(({ nick, loading }) => ({ nick, loading }));
    expect(progress()).toEqual([
      { nick: 'Ania', loading: NEARLY },
      { nick: 'Bartek', loading: HALFWAY },
    ]);
    s.a.send({ kind: 'loaded', tick: 0, world: 0 });
    s.advance(LOAD_VIEW_INTERVAL_MS);
    expect(s.a.last('clock')).toBeUndefined();
    expect(s.a.last('waiting')?.for.map(({ nick, reason }) => ({ nick, reason }))).toEqual([
      { nick: 'Bartek', reason: 'loading' },
    ]);
    s.b.send({ kind: 'loaded', tick: 0, world: 0 });
    s.advance(LOAD_VIEW_INTERVAL_MS);
    expect(s.a.last('clock')?.paused).toBe(false);
    expect(progress()).toEqual([
      { nick: 'Ania', loading: 100 },
      { nick: 'Bartek', loading: 100 },
    ]);
  });

  it('reads a loader that stopped answering as silent, not as loading', () => {
    const s = startingRoom();
    s.a.send({ kind: 'loaded', tick: 0, world: 0 });
    s.b.send({ kind: 'loading', progress: HALFWAY });
    const bartek = () => s.a.last('waiting')?.for.find(({ nick }) => nick === 'Bartek')?.reason;
    for (let ms = 0; ms <= SILENT_AFTER_MS; ms += TICK_MS) {
      s.advance(TICK_MS);
      const ping = s.a.last('ping');
      if (ping !== undefined) s.a.send({ kind: 'pong', t: ping.t });
    }
    expect(bartek()).toBe('silent');
    s.b.send({ kind: 'loading', progress: NEARLY });
    s.advance(TICK_MS);
    expect(bartek()).toBe('loading');
  });

  it('hands over the seat of a member whose boot stands still too long, and starts without it', () => {
    const s = startingRoom();
    s.a.send({ kind: 'loaded', tick: 0, world: 0 });
    s.b.send({ kind: 'loading', progress: HALFWAY });
    s.advance(LOADING_STALL_MS - 1);
    expect(s.a.last('clock')).toBeUndefined();
    expect(s.a.of('kicked')).toEqual([]);
    s.advance(1);
    const kicked = { kind: 'kicked', player: 1, nick: 'Bartek', mode: 'idle', cause: 'loadingTimedOut' };
    for (const peer of [s.a, s.b]) expect(peer.last('kicked')).toMatchObject(kicked);
    expect(s.b.of('left')).toHaveLength(1);
    expect(s.a.of('left')).toEqual([]);
    expect(s.a.of('error')).toEqual([]);
    expect(s.a.last('clock')?.paused).toBe(false);
    expect(s.a.last('room')?.room.members.map(({ nick }) => nick)).toEqual(['Ania']);
    expect(s.relay.roomCount).toBe(1);
  });

  it('ends the room for everyone when no player is left whose boot moves', () => {
    const s = startingRoom();
    s.a.send({ kind: 'loading', progress: NEARLY });
    s.b.send({ kind: 'loading', progress: HALFWAY });
    s.advance(LOADING_STALL_MS);
    for (const peer of [s.a, s.b]) {
      expect(peer.last('error')?.reason).toEqual({ code: 'loadingTimedOut', nick: 'Ania' });
      expect(peer.of('left')).toHaveLength(1);
    }
    expect(s.a.of('kicked')).toEqual([]);
    expect(s.relay.roomCount).toBe(0);
  });

  it('holds a stalled member until another player has built its world, then hands its seat over', () => {
    const s = startingRoom();
    s.b.send({ kind: 'loading', progress: HALFWAY });
    s.advance(LOADING_STALL_MS - 1);
    s.a.send({ kind: 'loading', progress: NEARLY });
    s.advance(1);
    expect(s.a.of('kicked')).toEqual([]);
    expect(s.relay.roomCount).toBe(1);
    s.a.send({ kind: 'loaded', tick: 0, world: 0 });
    s.advance(1);
    expect(s.a.last('kicked')).toMatchObject({ nick: 'Bartek', cause: 'loadingTimedOut' });
    expect(s.a.last('clock')?.paused).toBe(false);
  });

  it('counts an observer neither as a player left to start the game nor as a stalled one', () => {
    const s = roomOfThreeStarting();
    s.c.send({ kind: 'claimSeat', player: null });
    s.b.send({ kind: 'loaded', tick: 0, world: 0 });
    s.advance(LOADING_STALL_MS);
    expect(s.b.last('kicked')).toMatchObject({ nick: 'Ania', cause: 'loadingTimedOut' });
    expect(s.b.last('clock')?.paused).toBe(false);
    expect(s.c.of('left')).toEqual([]);
  });

  it('tells a stalled member that returns after the handover that it was kicked, once', () => {
    const s = startingRoom();
    s.a.send({ kind: 'loaded', tick: 0, world: 0 });
    s.relay.disconnect(s.b.handle);
    s.advance(LOADING_STALL_MS);
    const kicked = s.a.last('kicked');
    expect(kicked).toMatchObject({ nick: 'Bartek', cause: 'loadingTimedOut' });
    const back = s.introduce(TOKEN_B, 'Bartek');
    expect(back.sent.map(({ kind }) => kind)).toEqual(['welcome', 'kicked', 'left']);
    expect(back.last('kicked')).toEqual(kicked);
    const again = s.introduce(TOKEN_B, 'Bartek');
    expect(again.sent.map(({ kind }) => kind)).toEqual(['welcome']);
  });

  it('never starts without a member that dropped while loading, and starts once it returns and loads', () => {
    const s = startingRoom();
    s.a.send({ kind: 'loaded', tick: 0, world: 0 });
    s.relay.disconnect(s.b.handle);
    s.advance(LOADING_STALL_MS - 1);
    expect(s.a.last('clock')).toBeUndefined();
    expect(s.a.last('waiting')?.for.find((entry) => entry.nick === 'Bartek')?.reason).toBe('gone');
    const back = s.introduce(TOKEN_B, 'Bartek');
    s.advance(LOADING_STALL_MS - 1);
    expect(s.a.of('left')).toEqual([]);
    back.send({ kind: 'loaded', tick: 0, world: 0 });
    s.advance(1);
    expect(s.a.last('clock')?.paused).toBe(false);
  });

  it('counts the stall from the last progress, not from the start', () => {
    const s = startingRoom();
    s.a.send({ kind: 'loaded', tick: 0, world: 0 });
    s.advance(LOADING_STALL_MS - 1);
    s.b.send({ kind: 'loading', progress: HALFWAY });
    s.advance(LOADING_STALL_MS - 1);
    expect(s.a.of('left')).toEqual([]);
    s.b.send({ kind: 'loaded', tick: 0, world: 0 });
    s.advance(LOADING_STALL_MS);
    expect(s.a.of('left')).toEqual([]);
  });

  it('gives a member that loaded and then dropped before the start a fresh wait', () => {
    const s = startingRoom();
    s.a.send({ kind: 'loaded', tick: 0, world: 0 });
    s.b.send({ kind: 'loading', progress: HALFWAY });
    s.advance(LOADING_STALL_MS - 1);
    s.b.send({ kind: 'loading', progress: HALFWAY + 1 });
    s.relay.disconnect(s.a.handle);
    s.advance(LOADING_STALL_MS - 1);
    expect(s.b.of('left')).toEqual([]);
  });

  it('ends the room at once when a member leaves before the start', () => {
    const s = startingRoom();
    s.a.send({ kind: 'loaded', tick: 0, world: 0 });
    s.b.send({ kind: 'leaveRoom' });
    s.advance(1);
    expect(s.a.last('error')?.reason).toEqual({ code: 'leftBeforeStart', nick: 'Bartek' });
    expect(s.a.of('left')).toHaveLength(1);
    expect(s.a.of('clock')).toEqual([]);
    expect(s.relay.roomCount).toBe(0);
  });

  it('starts no clock from a world loaded between a leave and the room ending', () => {
    const s = roomOfThreeStarting();
    s.a.send({ kind: 'loaded', tick: 0, world: 0 });
    s.b.send({ kind: 'leaveRoom' });
    s.c.send({ kind: 'loaded', tick: 0, world: 0 });
    expect(s.a.of('clock')).toEqual([]);
    s.advance(1);
    expect(s.c.last('error')?.reason).toEqual({ code: 'leftBeforeStart', nick: 'Bartek' });
    expect(s.a.of('clock')).toEqual([]);
  });

  it('counts the stall from the start, however long the lobby was open', () => {
    const s = stage();
    const a = s.introduce(TOKEN_A, 'Ania');
    const b = s.introduce(TOKEN_B, 'Bartek');
    a.send({ kind: 'createRoom', settings: SETTINGS, seats: SEATS });
    b.send({ kind: 'joinRoom', roomId: a.last('room')?.room.id });
    a.send({ kind: 'claimSeat', player: 0 });
    b.send({ kind: 'claimSeat', player: 1 });
    s.advance(LOADING_STALL_MS * 2);
    a.send({ kind: 'setReady', ready: true });
    b.send({ kind: 'setReady', ready: true });
    a.send({ kind: 'start' });
    s.advance(1);
    expect(a.of('left')).toEqual([]);
  });
});
