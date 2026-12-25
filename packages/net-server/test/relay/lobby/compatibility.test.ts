import {
  type CompatibilityIssue,
  type LobbyCompatibility,
  PROTOCOL_VERSION,
  type RelayReason,
  type ServerMessage,
} from '@open-northland/net-protocol';
import type { ClientHandle } from '@open-northland/net-server';
import { describe, expect, it } from 'vitest';
import { TEST_COMPATIBILITY } from '../../support/compatibility.js';
import { SEATS, SETTINGS, stage, TOKEN_A, TOKEN_B, TOKEN_C } from '../../support/message-stage.js';

function incompatible(
  nick: string,
  kind: CompatibilityIssue['kind'],
  reason: CompatibilityIssue['reason'],
): RelayReason {
  return { code: 'incompatible', nick, kind, reason };
}

function lobby() {
  const s = stage(false);
  const a = s.introduce(TOKEN_A, 'Ania');
  const b = s.introduce(TOKEN_B, 'Bartek');
  a.send({ kind: 'createRoom', settings: SETTINGS, seats: SEATS });
  const roomId = a.last('room')?.room.id ?? '';
  b.send({ kind: 'joinRoom', roomId });
  a.send({ kind: 'claimSeat', player: 0 });
  b.send({ kind: 'claimSeat', player: 1 });
  const report = (compatibility: LobbyCompatibility | null = TEST_COMPATIBILITY): void => {
    a.send({ kind: 'setCompatibility', compatibility: TEST_COMPATIBILITY, mapRevision: 0 });
    b.send({ kind: 'setCompatibility', compatibility, mapRevision: 0 });
  };
  const ready = (): void => {
    a.send({ kind: 'setReady', ready: true });
    b.send({ kind: 'setReady', ready: true });
  };
  const readiness = () =>
    a
      .last('room')
      ?.room.seats.filter((seat) => seat.nick !== null)
      .map((seat) => seat.ready);
  return { ...s, a, b, roomId, report, ready, readiness };
}

describe('lobby compatibility gate', () => {
  it('requires reports before ready and checks them again before start', () => {
    const s = lobby();
    s.ready();
    expect(s.a.last('rejected')?.reason).toEqual(incompatible('Ania', 'report', 'missing'));
    s.a.send({ kind: 'start' });
    expect(s.a.last('rejected')?.reason).toEqual(incompatible('Ania', 'report', 'missing'));
    s.report();
    s.ready();
    expect(s.readiness()).toEqual([true, true]);
    s.a.send({ kind: 'start' });
    expect(s.a.last('start')).toBeDefined();
  });

  it.each(['map', 'protocol'] as const)('names the member and a %s mismatch', (kind) => {
    const s = lobby();
    const mismatch = {
      ...TEST_COMPATIBILITY,
      [kind]: kind === 'protocol' ? PROTOCOL_VERSION + 1 : 'c'.repeat(64),
    };
    s.report(mismatch);
    s.ready();
    expect(s.readiness()).toEqual([false, false]);
    s.a.send({ kind: 'start' });
    expect(s.a.last('rejected')?.reason).toEqual(incompatible('Bartek', kind, 'mismatch'));
    expect(s.b.of('start')).toEqual([]);
  });

  it('withdraws only the reporting member’s ready, and keeps no-op reports and seat claims ready', () => {
    const s = lobby();
    s.report();
    s.ready();
    s.report();
    s.a.send({ kind: 'claimSeat', player: 0 });
    expect(s.readiness()).toEqual([true, true]);
    s.b.send({ kind: 'setCompatibility', compatibility: null, mapRevision: 0 });
    expect(s.readiness()).toEqual([true, false]);
    s.a.send({ kind: 'start' });
    expect(s.a.last('rejected')?.reason).toEqual(incompatible('Bartek', 'report', 'missing'));
    s.report();
    s.a.send({ kind: 'start' });
    expect(s.a.last('rejected')?.reason).toMatchObject({ code: 'memberNotReady' });
  });

  it('keeps ready through others joining and leaving, and withdraws a mover’s or a reconnecting member’s', () => {
    const s = lobby();
    s.report();
    s.ready();
    const c = s.introduce(TOKEN_C, 'Cezary');
    c.send({ kind: 'joinRoom', roomId: s.roomId });
    expect(s.readiness()).toEqual([true, true]);
    c.send({ kind: 'leaveRoom' });
    expect(s.readiness()).toEqual([true, true]);
    s.b.send({ kind: 'claimSeat', player: 2 });
    expect(s.readiness()).toEqual([true, false]);
    s.ready();
    const back = s.introduce(TOKEN_B, 'Renamed');
    expect(back.last('welcome')?.nick).toBe('Bartek');
    expect(s.readiness()).toEqual([true, false]);
    s.a.send({ kind: 'start' });
    expect(s.a.last('rejected')?.reason).toEqual(incompatible('Bartek', 'report', 'missing'));
  });

  it('lets only the creator change settings, refuses a world among them and keeps ready', () => {
    const s = lobby();
    s.report();
    s.ready();
    const settings = {
      name: SETTINGS.name,
      seed: SETTINGS.seed,
      speed: SETTINGS.speed,
      rules: SETTINGS.rules,
    };
    s.b.send({ kind: 'setSettings', settings: { ...settings, speed: 2 } });
    expect(s.b.last('rejected')?.reason).toEqual({ code: 'creatorOnly' });
    expect(s.readiness()).toEqual([true, true]);
    s.a.send({ kind: 'setSettings', settings });
    expect(s.readiness()).toEqual([true, true]);
    s.a.send({ kind: 'setSettings', settings: { ...settings, seed: 99, speed: 2 } });
    expect(s.readiness()).toEqual([true, true]);
    expect(s.a.last('room')?.room.settings).toEqual({ ...SETTINGS, seed: 99, speed: 2 });
    s.a.send({ kind: 'setSettings', settings: { ...settings, world: { kind: 'map', mapId: 'other' } } });
    expect(s.a.last('rejected')?.reason).toEqual({
      code: 'malformed',
      detail: expect.stringMatching(/only with changeMap/),
    });
    s.ready();
    s.a.send({ kind: 'start' });
    expect(s.b.last('start')?.session).toMatchObject({ seed: 99, speed: 2, world: SETTINGS.world });
    s.b.send({ kind: 'setCompatibility', compatibility: TEST_COMPATIBILITY, mapRevision: 0 });
    expect(s.b.last('rejected')?.reason).toEqual({ code: 'gameStarted' });
  });

  it('lets the creator move a member, swapping seats and keeping both ready', () => {
    const s = lobby();
    s.report();
    s.ready();
    s.b.send({ kind: 'moveMember', nick: 'Ania', player: 2 });
    expect(s.b.last('rejected')?.reason).toEqual({ code: 'creatorOnly' });
    s.a.send({ kind: 'moveMember', nick: 'Nobody', player: 2 });
    expect(s.a.last('rejected')?.reason).toEqual({ code: 'notMember', nick: 'Nobody' });
    s.a.send({ kind: 'moveMember', nick: 'Bartek', player: 9 });
    expect(s.a.last('rejected')?.reason).toEqual({ code: 'noSeat', player: 9 });
    s.a.send({ kind: 'moveMember', nick: 'Bartek', player: 2 });
    const seats = () => s.a.last('room')?.room.seats.map((seat) => [seat.nick, seat.ready]);
    expect(seats()).toEqual([
      ['Ania', true],
      [null, false],
      ['Bartek', true],
    ]);
    s.a.send({ kind: 'moveMember', nick: 'Bartek', player: 0 });
    expect(seats()).toEqual([
      ['Bartek', true],
      [null, false],
      ['Ania', true],
    ]);
    s.a.send({ kind: 'moveMember', nick: 'Bartek', player: null });
    expect(seats()).toEqual([
      [null, false],
      [null, false],
      ['Ania', true],
    ]);
    s.a.send({ kind: 'moveMember', nick: 'Bartek', player: 2 });
    expect(seats()).toEqual([
      [null, false],
      [null, false],
      ['Bartek', false],
    ]);
    expect(s.a.last('room')?.room.members.find((member) => member.nick === 'Ania')?.seat).toBeNull();
  });

  it('announces a canonical duplicate nick after entering, before synchronous room actions', () => {
    const s = stage(false);
    const a = s.introduce(TOKEN_A, 'Ania');
    a.send({ kind: 'createRoom', settings: SETTINGS, seats: SEATS });
    const messages: ServerMessage[] = [];
    let handle: ClientHandle | null = null;
    let nick = 'Ania';
    handle = s.relay.connect({
      send: (message) => {
        messages.push(message);
        if (message.kind === 'welcome') nick = message.nick;
        if (
          message.kind === 'room' &&
          handle !== null &&
          message.room.members.find((member) => member.nick === nick)?.compatibility === null
        ) {
          s.relay.receive(handle, {
            kind: 'setCompatibility',
            compatibility: TEST_COMPATIBILITY,
            mapRevision: 0,
          });
        }
      },
      close: () => undefined,
    });
    s.relay.receive(handle, { kind: 'hello', protocol: PROTOCOL_VERSION, token: TOKEN_B, nick: 'Ania' });
    s.relay.receive(handle, { kind: 'joinRoom', roomId: a.last('room')?.room.id });
    expect(nick).toBe('Ania#2');
    expect(messages.filter((message) => message.kind === 'rejected')).toEqual([]);
    expect(a.last('room')?.room.members.find((member) => member.nick === 'Ania#2')?.compatibility).toEqual(
      TEST_COMPATIBILITY,
    );
  });
});
