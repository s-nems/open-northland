import { createHash } from 'node:crypto';
import { NO_RULE_OVERRIDES } from '@open-northland/lockstep';
import { type RoomSettings, TRANSFER_REQUEST_COOLDOWN_MS } from '@open-northland/net-protocol';
import { describe, expect, it } from 'vitest';
import { TEST_COMPATIBILITY } from '../../support/compatibility.js';
import { SEATS, SETTINGS, stage, startingRoom, TOKEN_A, TOKEN_B } from '../../support/message-stage.js';

const OTHER = {
  ...SETTINGS,
  world: { kind: 'map' as const, mapId: 'other' },
  mapOrigin: 'user' as const,
};
const OTHER_SEATS = [
  { player: 0, mode: 'computer' as const, claimable: true, offers: ['idle', 'computer'] as const, color: 0 },
  { player: 3, mode: 'idle' as const, claimable: true, offers: ['idle', 'computer'] as const, color: 3 },
];

function lobby(settings: RoomSettings = SETTINGS) {
  const s = stage();
  const a = s.introduce(TOKEN_A, 'Ania');
  const b = s.introduce(TOKEN_B, 'Bartek');
  a.send({ kind: 'createRoom', settings, seats: SEATS });
  const roomId = a.last('room')?.room.id ?? '';
  b.send({ kind: 'joinRoom', roomId });
  a.send({ kind: 'claimSeat', player: 0 });
  b.send({ kind: 'claimSeat', player: 1 });
  return { ...s, a, b, roomId };
}

describe('room map replacement', () => {
  it('lets only the creator replace the map in the lobby and resets seats, readiness and compatibility', () => {
    const s = lobby();
    s.a.send({ kind: 'setReady', ready: true });
    s.b.send({ kind: 'setReady', ready: true });
    s.b.send({ kind: 'setMap', settings: OTHER, seats: OTHER_SEATS });
    expect(s.b.last('rejected')?.reason).toEqual({ code: 'creatorOnly' });
    s.a.send({ kind: 'setMap', settings: OTHER, seats: OTHER_SEATS });
    const view = s.a.last('room')?.room;
    expect(view?.settings).toEqual(OTHER);
    expect(view?.seats.map((seat) => [seat.player, seat.mode, seat.color, seat.nick, seat.ready])).toEqual([
      [0, 'computer', 0, null, false],
      [3, 'idle', 3, null, false],
    ]);
    expect(view?.members.every((member) => member.seat === null && member.compatibility === null)).toBe(true);
    const refused = s.a.of('rejected').length;
    s.a.send({ kind: 'setReady', ready: true });
    expect(s.a.of('rejected')).toHaveLength(refused + 1);
    expect(s.a.last('rejected')?.reason).toEqual({ code: 'seatRequired' });
    s.a.send({ kind: 'start' });
    expect(s.a.last('rejected')?.reason).toEqual({
      code: 'incompatible',
      nick: 'Ania',
      kind: 'report',
      reason: 'missing',
    });
    s.a.send({ kind: 'setCompatibility', compatibility: TEST_COMPATIBILITY });
    s.b.send({ kind: 'setCompatibility', compatibility: TEST_COMPATIBILITY });
    s.a.send({ kind: 'claimSeat', player: 0 });
    s.b.send({ kind: 'claimSeat', player: 3 });
    s.a.send({ kind: 'setReady', ready: true });
    s.b.send({ kind: 'setReady', ready: true });
    s.a.send({ kind: 'start' });
    expect(s.a.last('start')?.session.world).toEqual(OTHER.world);
    expect(s.a.last('start')?.session.seats).toEqual([
      { player: 0, mode: 'human', color: 0 },
      { player: 3, mode: 'human', color: 3 },
    ]);
  });

  it('refuses a map replacement after the game starts', () => {
    const s = startingRoom();
    s.a.send({ kind: 'setMap', settings: OTHER, seats: OTHER_SEATS });
    expect(s.a.last('rejected')?.reason).toEqual({ code: 'gameStarted' });
  });

  it('drops the kept map and serves the new map to a member who asks for it', () => {
    const s = lobby(OTHER);
    const roomId = s.a.last('room')?.room.id;
    expect(roomId).toBeDefined();
    const oldBytes = Buffer.from('old map').toString('base64');
    const newBytes = Buffer.from('new map').toString('base64');
    s.a.send({ kind: 'blob', type: 'map', to: 'Ania', tick: null, bytes: oldBytes });
    s.b.send({ kind: 'requestMap' });
    expect(s.b.last('blob')).toMatchObject({ type: 'map', bytes: oldBytes });
    s.advance(TRANSFER_REQUEST_COOLDOWN_MS);
    s.a.send({
      kind: 'setMap',
      settings: { ...OTHER, world: { kind: 'map', mapId: 'third' } },
      seats: OTHER_SEATS,
    });
    s.advance(TRANSFER_REQUEST_COOLDOWN_MS);
    const blobsBefore = s.b.of('blob').length;
    s.b.send({ kind: 'requestMap' });
    expect(s.b.of('blob')).toHaveLength(blobsBefore);
    expect(s.a.last('mapRequest')?.from).toBe('Bartek');
    s.a.send({ kind: 'blob', type: 'map', to: 'Ania', tick: null, bytes: newBytes });
    expect(s.b.last('blob')?.bytes).toBe(newBytes);
  });

  it('drops a cached initial save and lifts saved restrictions when the world is replaced', () => {
    const bytes = Buffer.from('opaque save').toString('base64');
    const identity = { tick: 73, fingerprint: createHash('sha256').update(bytes).digest('hex') };
    const s = lobby({ ...SETTINGS, initialSave: identity, mapOrigin: 'user' });
    s.a.send({ kind: 'blob', type: 'initialSave', to: null, tick: identity.tick, bytes });
    s.a.send({
      kind: 'setSettings',
      settings: { name: SETTINGS.name, seed: 99, rules: NO_RULE_OVERRIDES, speed: 1 },
    });
    expect(s.a.last('rejected')?.reason).toEqual({ code: 'savedRulesFixed' });
    s.a.send({ kind: 'setMap', settings: OTHER, seats: OTHER_SEATS });
    expect(s.a.last('room')?.room.settings.initialSave).toBeUndefined();
    s.a.send({ kind: 'requestInitialSave' });
    expect(s.a.last('rejected')?.reason).toEqual({ code: 'notFromSave' });
    const refused = s.a.of('rejected').length;
    s.a.send({
      kind: 'setSettings',
      settings: { name: OTHER.name, seed: 99, rules: NO_RULE_OVERRIDES, speed: 2 },
    });
    expect(s.a.of('rejected')).toHaveLength(refused);
    expect(s.a.last('room')?.room.settings).toMatchObject({ seed: 99, speed: 2 });
    s.a.send({ kind: 'claimSeat', player: 0 });
    s.a.send({ kind: 'setCompatibility', compatibility: TEST_COMPATIBILITY });
    s.b.send({ kind: 'setCompatibility', compatibility: TEST_COMPATIBILITY });
    s.a.send({ kind: 'setReady', ready: true });
    expect(s.a.of('rejected')).toHaveLength(refused);
  });
});
