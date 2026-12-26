import { createHash } from 'node:crypto';
import { MAX_SPEED, type RoomSeatSetup, type RoomSettings } from '@open-northland/net-protocol';
import { describe, expect, it } from 'vitest';
import { HALL_REFRESH_MS } from '../../../src/relay/hall/board.js';
import { TEST_COMPATIBILITY } from '../../support/compatibility.js';
import {
  type Peer,
  SEATS,
  SETTINGS,
  stage,
  startedRoom,
  TOKEN_A,
  TOKEN_B,
  TOKEN_C,
} from '../../support/message-stage.js';

/** The creator puts another map or save into a room people already sit in. */

const TOKEN_D = 'token-d-0123456789ab';
const PASSWORD = 'tajne hasło';
/** A link slow enough to span more ticks at a higher speed. */
const ROUND_TRIP_MS = 200;
const SAVE_BYTES = Buffer.from('opaque save').toString('base64');
const SAVE = { fingerprint: createHash('sha256').update(SAVE_BYTES).digest('hex'), tick: 73 };

/** A room on a map its creator made, so the relay carries the map to members without it. */
const FIRST: RoomSettings = {
  ...SETTINGS,
  mapOrigin: 'user',
  mapVersion: { label: '4.0', changed: false },
  options: { ct1: 2 },
};
const NEXT: RoomSettings = {
  ...SETTINGS,
  name: 'Wyspa',
  world: { kind: 'map', mapId: 'wyspa' },
  seed: 21,
  mapOrigin: 'user',
};
const SAVED: RoomSettings = { ...NEXT, name: 'Zapis', initialSave: SAVE };

const seat = (player: number, claimable = true): RoomSeatSetup => ({
  player,
  mode: claimable ? 'idle' : 'map-ai',
  claimable,
  offers: claimable ? ['idle', 'computer'] : ['map-ai'],
  color: player,
});

/** Ania's room on the first map with Bartek in it: seats 0 and 1, both ready. */
function readyRoom(settings = FIRST) {
  const s = stage();
  const a = s.introduce(TOKEN_A, 'Ania');
  const b = s.introduce(TOKEN_B, 'Bartek');
  a.send({ kind: 'createRoom', settings, seats: SEATS, password: PASSWORD });
  const roomId = a.last('room')?.room.id ?? '';
  b.send({ kind: 'joinRoom', roomId, password: PASSWORD });
  a.send({ kind: 'claimSeat', player: 0 });
  b.send({ kind: 'claimSeat', player: 1 });
  for (const peer of [a, b]) peer.send({ kind: 'setReady', ready: true });
  return { ...s, a, b, roomId };
}

const changeMap = (settings: RoomSettings, seats: readonly RoomSeatSetup[] = SEATS) => ({
  kind: 'changeMap',
  settings,
  seats,
});
const report = (mapRevision: number, save?: string) => ({
  kind: 'setCompatibility',
  compatibility: { ...TEST_COMPATIBILITY, ...(save === undefined ? {} : { save }) },
  mapRevision,
});
const mapText = (label: string) => Buffer.from(`map ${label}`).toString('base64');
const upload = (mapRevision: number, to: string, label: string) => ({
  kind: 'blob',
  type: 'map',
  mapRevision,
  to,
  tick: null,
  bytes: mapText(label),
});

const room = (peer: Peer) => peer.last('room')?.room;
const seating = (peer: Peer) =>
  Object.fromEntries(room(peer)?.members.map((member) => [member.nick, member.seat]) ?? []);

describe('changing the map', () => {
  it('is the creator’s, in the lobby', () => {
    const { b } = readyRoom();
    const before = room(b);
    b.send(changeMap(NEXT));
    expect(b.last('rejected')).toMatchObject({ of: 'changeMap', reason: { code: 'creatorOnly' } });
    expect(room(b)).toEqual(before);

    const started = startedRoom();
    started.a.send(changeMap(NEXT));
    expect(started.a.last('rejected')?.reason).toEqual({ code: 'gameStarted' });
    expect(room(started.a)?.settings).toEqual(SETTINGS);
  });

  it('replaces everything creation fixed, from a map to a save and back, and keeps the room around it', () => {
    const { a, b, introduce, roomId } = readyRoom();
    const banned = introduce(TOKEN_C, 'Cezary');
    banned.send({ kind: 'joinRoom', roomId, password: PASSWORD });
    a.send({ kind: 'banMember', nick: 'Cezary' });
    b.send({ kind: 'chat', text: 'inna mapa?' });
    for (const settings of [NEXT, SAVED, FIRST]) {
      a.send(changeMap(settings, [seat(0), seat(4)]));
      expect(room(b)?.settings).toEqual(settings);
      expect(room(b)?.seats.map((each) => each.player)).toEqual([0, 4]);
      expect(room(b)).toMatchObject({ id: roomId, creator: 'Ania', locked: true });
    }
    banned.send({ kind: 'joinRoom', roomId, password: PASSWORD });
    expect(banned.last('rejected')?.reason).toEqual({ code: 'banned' });
    const late = introduce(TOKEN_D, 'Dorota');
    late.send({ kind: 'joinRoom', roomId });
    expect(late.last('rejected')?.reason).toEqual({ code: 'wrongPassword' });
    late.send({ kind: 'joinRoom', roomId, password: PASSWORD });
    expect(late.last('chatHistory')?.lines.map((line) => line.text)).toEqual(['inna mapa?']);
  });

  it('keeps a member’s seat where the new map has it and moves the rest down in their old order', () => {
    const { a, b, introduce, roomId } = readyRoom();
    const c = introduce(TOKEN_C, 'Cezary');
    const d = introduce(TOKEN_D, 'Dorota');
    for (const peer of [c, d]) peer.send({ kind: 'joinRoom', roomId, password: PASSWORD });
    a.send(changeMap(NEXT, [seat(0), seat(1), seat(2), seat(3)]));
    // The order of joining is not the order of the seats.
    for (const [peer, player] of [
      [a, null],
      [b, null],
      [a, 3],
      [b, 2],
      [c, 0],
    ] as const)
      peer.send({ kind: 'claimSeat', player });
    expect(seating(a)).toEqual({ Ania: 3, Bartek: 2, Cezary: 0, Dorota: null });

    a.send(changeMap(NEXT, [seat(0), seat(2, false), seat(4), seat(5)]));
    expect(seating(a)).toEqual({ Ania: 5, Bartek: 4, Cezary: 0, Dorota: null });
    a.send(changeMap(NEXT, [seat(0), seat(1)]));
    expect(seating(a)).toEqual({ Ania: null, Bartek: 1, Cezary: 0, Dorota: null });
    expect(room(a)?.seats.map((each) => each.nick)).toEqual(['Cezary', 'Bartek']);
  });

  it('withdraws every report and readiness, and ignores a report made for the map before', () => {
    const { a, b } = readyRoom();
    expect(room(a)?.seats.map((each) => each.ready)).toEqual([true, true, false]);
    a.send(changeMap(NEXT));
    expect(room(a)?.mapRevision).toBe(1);
    expect(room(a)?.seats.map((each) => each.ready)).toEqual([false, false, false]);
    for (const peer of [a, b]) peer.send(report(0));
    expect(room(a)?.members.map((member) => member.compatibility)).toEqual([null, null]);
    expect([...a.of('rejected'), ...b.of('rejected')]).toEqual([]);
    b.send({ kind: 'setReady', ready: true });
    expect(b.last('rejected')?.reason).toMatchObject({ code: 'incompatible', kind: 'report' });
    for (const peer of [a, b]) peer.send(report(1));
    b.send({ kind: 'setReady', ready: true });
    expect(room(a)?.seats.map((each) => each.ready)).toEqual([false, true, false]);
  });

  it('takes the same map and seats again without moving anybody', () => {
    const { a, b } = readyRoom();
    a.send(changeMap(FIRST));
    expect(room(b)?.settings).toEqual(FIRST);
    expect(seating(b)).toEqual({ Ania: 0, Bartek: 1 });
    for (const peer of [a, b]) peer.send(report(1));
    for (const peer of [a, b]) peer.send({ kind: 'setReady', ready: true });
    a.send({ kind: 'start' });
    expect(b.last('start')?.session.world).toEqual(FIRST.world);
  });

  it('serves neither the kept map nor a late copy of the map before', () => {
    const { a, b } = readyRoom();
    a.send(upload(0, 'Ania', 'first'));
    a.send(changeMap(NEXT));
    b.send({ kind: 'requestMap' });
    expect(a.of('mapRequest')).toEqual([{ kind: 'mapRequest', from: 'Bartek' }]);
    a.send(upload(0, 'Bartek', 'first'));
    expect(b.of('blob')).toEqual([]);
    expect(a.of('rejected')).toEqual([]);
    a.send(upload(1, 'Ania', 'next'));
    expect(b.of('blob').map((blob) => blob.bytes)).toEqual([mapText('next')]);
  });

  it('drops the members waiting for the map before, who may ask for the new one at once', () => {
    const { a, b } = readyRoom();
    b.send({ kind: 'requestMap' });
    a.send(changeMap(NEXT));
    a.send(upload(1, 'Ania', 'next'));
    expect(b.of('blob')).toEqual([]);
    b.send({ kind: 'requestMap' });
    expect(b.of('blob').map((blob) => blob.bytes)).toEqual([mapText('next')]);
  });

  it('drops the uploaded save with the choice it belonged to', () => {
    const { a, b } = readyRoom(SAVED);
    const saveUpload = { kind: 'blob', type: 'initialSave', to: null, tick: SAVE.tick, bytes: SAVE_BYTES };
    a.send(saveUpload);
    expect(b.of('blob')).toHaveLength(1);
    a.send(changeMap(SAVED));
    b.send({ kind: 'requestInitialSave' });
    expect(b.last('rejected')?.reason).toEqual({ code: 'initialSaveMissing' });
    a.send(changeMap(NEXT));
    a.send(saveUpload);
    expect(a.last('rejected')?.reason).toEqual({ code: 'notFromSave' });
    expect(b.of('blob')).toHaveLength(1);
  });

  it('starts every member on the new map', () => {
    const { a, b, introduce, roomId } = readyRoom(SAVED);
    const observer = introduce(TOKEN_C, 'Cezary');
    observer.send({ kind: 'joinRoom', roomId, password: PASSWORD });
    a.send(changeMap(NEXT, [seat(1), seat(6)]));
    for (const peer of [a, b, observer]) peer.send(report(1));
    for (const peer of [a, b]) peer.send({ kind: 'setReady', ready: true });
    a.send({ kind: 'start' });
    const session = {
      world: NEXT.world,
      seed: NEXT.seed,
      rules: NEXT.rules,
      speed: NEXT.speed,
      seats: [
        { player: 1, mode: 'human', color: 1 },
        { player: 6, mode: 'human', color: 6 },
      ],
    };
    for (const [peer, localSeat] of [
      [a, 6],
      [b, 1],
      [observer, 'observer'],
    ] as const)
      expect(peer.of('start')).toEqual([
        { kind: 'start', session: { ...session, localSeat }, snapshotTick: null },
      ]);
  });

  it('shows the new map in the hall', () => {
    const { a, introduce, advance } = readyRoom();
    const outside = introduce(TOKEN_C, 'Cezary');
    advance(HALL_REFRESH_MS);
    expect(outside.last('rooms')?.rooms).toMatchObject([{ name: FIRST.name, world: FIRST.world, seats: 3 }]);
    a.send(changeMap(NEXT, [seat(0)]));
    advance(HALL_REFRESH_MS);
    expect(outside.last('rooms')?.rooms).toMatchObject([{ name: NEXT.name, world: NEXT.world, seats: 1 }]);
  });

  it('counts each measured link in ticks of the new speed', () => {
    const { a, advance } = readyRoom();
    while (a.last('ping') === undefined) advance(ROUND_TRIP_MS);
    const ping = a.last('ping')?.t;
    advance(ROUND_TRIP_MS);
    a.send({ kind: 'pong', t: ping });
    const measured = a.last('delay')?.ticks;
    expect(measured).toBeDefined();
    a.send(changeMap({ ...NEXT, speed: MAX_SPEED }));
    expect(a.last('delay')?.ticks).toBeGreaterThan(measured ?? 0);
  });
});
