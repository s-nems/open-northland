import { createHash } from 'node:crypto';
import { TRANSFER_REQUEST_COOLDOWN_MS } from '@open-northland/net-protocol';
import { describe, expect, it } from 'vitest';
import { LobbyTransfers, MAP_ASK_LAPSE_MS } from '../../../src/relay/lobby/transfers.js';
import { createMember, type Member } from '../../../src/relay/member.js';
import { TEST_COMPATIBILITY } from '../../support/compatibility.js';
import { SEATS, SETTINGS, stage, TOKEN_A, TOKEN_B, TOKEN_C } from '../../support/message-stage.js';

const bytes = Buffer.from('opaque save').toString('base64');
const identity = { fingerprint: createHash('sha256').update(bytes).digest('hex'), tick: 73 };
function lobby() {
  const s = stage();
  const a = s.introduce(TOKEN_A, 'Ania');
  const b = s.introduce(TOKEN_B, 'Bartek');
  a.send({
    kind: 'createRoom',
    settings: { ...SETTINGS, initialSave: identity, mapOrigin: 'user' },
    seats: SEATS,
  });
  b.send({ kind: 'joinRoom', roomId: a.last('room')?.room.id });
  a.send({ kind: 'claimSeat', player: 0 });
  b.send({ kind: 'claimSeat', player: 1 });
  for (const p of [a, b])
    p.send({
      kind: 'setCompatibility',
      compatibility: { ...TEST_COMPATIBILITY, save: identity.fingerprint },
    });
  return { ...s, a, b };
}
const upload = { kind: 'blob', type: 'initialSave', to: null, tick: identity.tick, bytes };
describe('immutable lobby files', () => {
  it('requires the exact creator upload and every save report before readiness', () => {
    const { a, b } = lobby();
    a.send({ kind: 'setReady', ready: true });
    expect(a.last('rejected')?.reason).toEqual({ code: 'initialSaveMissing' });
    b.send(upload);
    expect(b.last('rejected')?.reason).toEqual({ code: 'creatorOnly' });
    a.send({ ...upload, bytes: Buffer.from('different').toString('base64') });
    expect(a.last('rejected')?.reason).toEqual({ code: 'initialSaveFingerprintMismatch' });
    a.send(upload);
    b.send({ kind: 'setCompatibility', compatibility: TEST_COMPATIBILITY });
    a.send({ kind: 'setReady', ready: true });
    expect(a.last('rejected')?.reason).toMatchObject({ code: 'incompatible', nick: 'Bartek', kind: 'save' });
  });
  it('starts at the declared saved tick and serves cached bytes instead of fresh tick zero', () => {
    const { a, b } = lobby();
    a.send(upload);
    for (const p of [a, b]) p.send({ kind: 'setReady', ready: true });
    a.send({ kind: 'start' });
    expect(a.last('start')).toMatchObject({ snapshotTick: 73, session: { initialSave: identity } });
    a.send({ kind: 'loaded', tick: 0, world: 73 });
    expect(a.last('rejected')?.reason).toEqual({ code: 'worldTickMismatch', tick: 73 });
    b.send({ kind: 'loaded', tick: null, world: 0 });
    expect(b.last('blob')).toMatchObject({ type: 'snapshot', tick: 73, bytes });
  });
  it('retains the pinned initial save after its creator leaves', () => {
    const { a, b } = lobby();
    a.send(upload);
    a.send({ kind: 'leaveRoom' });
    b.send({ kind: 'requestInitialSave' });
    expect(b.last('blob')).toMatchObject({ type: 'initialSave', tick: 73, bytes });
  });
  it('lets the creator resolve vacant saved seats without removing them', () => {
    const { a, b } = lobby();
    a.send({ kind: 'setSeat', player: 2, mode: 'idle' });
    expect(a.last('room')?.room.seats.find((seat) => seat.player === 2)?.mode).toBe('idle');
    b.send({ kind: 'setSeat', player: 2, mode: 'computer' });
    expect(b.last('rejected')?.reason).toEqual({ code: 'creatorOnly' });
    a.send({ kind: 'setSeat', player: 2, mode: 'computer' });
    expect(a.last('room')?.room.seats.find((seat) => seat.player === 2)?.mode).toBe('computer');
    a.send({ kind: 'setSeat', player: 2, mode: 'absent' });
    expect(a.last('rejected')?.reason).toEqual({ code: 'savedSeatsFixed' });
  });
  it('locks saved overrides and routes a map request to the current creator once while it is asked', () => {
    const { a, b, advance } = lobby();
    a.send({ kind: 'setSeat', player: 2, color: 3 });
    expect(a.last('rejected')?.reason).toEqual({ code: 'savedSeatsFixed' });
    a.send({ kind: 'setSettings', settings: { ...SETTINGS, seed: 9, world: undefined } });
    expect(a.last('rejected')?.reason).toEqual({ code: 'savedRulesFixed' });
    b.send({ kind: 'requestMap' });
    expect(a.last('mapRequest')).toEqual({ kind: 'mapRequest', from: 'Bartek' });
    b.send({ kind: 'requestMap' });
    expect(b.last('rejected')?.reason).toEqual({ code: 'retryTooSoon' });
    advance(TRANSFER_REQUEST_COOLDOWN_MS);
    b.send({ kind: 'requestMap' });
    expect(a.of('mapRequest')).toHaveLength(1);
    b.send({ kind: 'blob', type: 'map', tick: null, to: null, bytes });
    expect(b.last('rejected')?.reason).toEqual({ code: 'creatorOnly' });
  });
});
describe('catalogue maps', () => {
  const catalogMap = { entryId: 'cn-zatoka', mapId: 'zatoka', fingerprint: 'd'.repeat(64), irVersion: 3 };
  it('keeps the announcement through a settings change and relays the creator map as a fallback', () => {
    const s = stage();
    const a = s.introduce(TOKEN_A, 'Ania');
    const b = s.introduce(TOKEN_B, 'Bartek');
    a.send({ kind: 'createRoom', settings: { ...SETTINGS, mapOrigin: 'catalog', catalogMap }, seats: SEATS });
    b.send({ kind: 'joinRoom', roomId: a.last('room')?.room.id });
    a.send({ kind: 'setSettings', settings: { ...SETTINGS, seed: 9, world: undefined } });
    expect(b.last('room')?.room.settings).toMatchObject({ seed: 9, mapOrigin: 'catalog', catalogMap });
    b.send({ kind: 'requestMap' });
    expect(a.last('mapRequest')).toEqual({ kind: 'mapRequest', from: 'Bartek' });
    a.send({ kind: 'blob', type: 'map', tick: null, to: 'Bartek', bytes });
    expect(b.last('blob')).toMatchObject({ type: 'map', from: 'Ania', bytes });
  });
});
describe("the creator's map version", () => {
  it('reaches a joining member and stays through a settings change', () => {
    const mapVersion = { label: '1.0', changed: false };
    const s = stage();
    const a = s.introduce(TOKEN_A, 'Ania');
    const b = s.introduce(TOKEN_B, 'Bartek');
    a.send({ kind: 'createRoom', settings: { ...SETTINGS, mapOrigin: 'user', mapVersion }, seats: SEATS });
    b.send({ kind: 'joinRoom', roomId: a.last('room')?.room.id });
    expect(b.last('room')?.room.settings.mapVersion).toEqual(mapVersion);
    a.send({ kind: 'setSettings', settings: { ...SETTINGS, seed: 9, world: undefined } });
    expect(b.last('room')?.room.settings).toMatchObject({ seed: 9, mapVersion });
  });
});
describe('the kept map', () => {
  const mapText = (label: string) => Buffer.from(`map ${label}`).toString('base64');
  function mapLobby() {
    const s = stage();
    const a = s.introduce(TOKEN_A, 'Ania');
    const b = s.introduce(TOKEN_B, 'Bartek');
    a.send({ kind: 'createRoom', settings: { ...SETTINGS, mapOrigin: 'user' }, seats: SEATS });
    b.send({ kind: 'joinRoom', roomId: a.last('room')?.room.id });
    return { ...s, a, b };
  }
  const deliverTo = (nick: string, bytes: string) => ({
    kind: 'blob',
    type: 'map',
    tick: null,
    to: nick,
    bytes,
  });

  it('serves the creator text again and replaces it with the next map the creator sends', () => {
    const { a, b, advance } = mapLobby();
    b.send({ kind: 'requestMap' });
    expect(a.of('mapRequest')).toHaveLength(1);
    a.send(deliverTo('Bartek', mapText('first')));
    advance(TRANSFER_REQUEST_COOLDOWN_MS);
    b.send({ kind: 'requestMap' });
    expect(a.of('mapRequest')).toHaveLength(1);
    expect(b.last('blob')).toEqual({
      kind: 'blob',
      type: 'map',
      from: 'Ania',
      tick: null,
      bytes: mapText('first'),
    });
    a.send(deliverTo('Bartek', mapText('second')));
    advance(TRANSFER_REQUEST_COOLDOWN_MS);
    b.send({ kind: 'requestMap' });
    expect(b.of('blob')).toHaveLength(4);
    expect(b.last('blob')?.bytes).toBe(mapText('second'));
  });

  it('keeps a map the creator deposits for itself without forwarding it, and replaces it with the next', () => {
    const { a, b, advance } = mapLobby();
    a.send(deliverTo('Ania', mapText('first')));
    expect(a.of('rejected')).toEqual([]);
    expect(a.of('blob')).toEqual([]);
    expect(b.of('blob')).toEqual([]);
    b.send({ kind: 'requestMap' });
    expect(a.of('mapRequest')).toEqual([]);
    expect(b.last('blob')).toEqual({
      kind: 'blob',
      type: 'map',
      from: 'Ania',
      tick: null,
      bytes: mapText('first'),
    });
    a.send(deliverTo('Ania', mapText('second')));
    advance(TRANSFER_REQUEST_COOLDOWN_MS);
    b.send({ kind: 'requestMap' });
    expect(b.of('blob')).toHaveLength(2);
    expect(b.last('blob')?.bytes).toBe(mapText('second'));
  });

  it('refuses a deposit from a guest and after the start', () => {
    const { a, b } = mapLobby();
    b.send(deliverTo('Bartek', mapText('guest')));
    expect(b.last('rejected')?.reason).toEqual({ code: 'creatorOnly' });
    a.send({ kind: 'claimSeat', player: 0 });
    b.send({ kind: 'claimSeat', player: 1 });
    for (const p of [a, b]) {
      p.send({ kind: 'setCompatibility', compatibility: TEST_COMPATIBILITY });
      p.send({ kind: 'setReady', ready: true });
    }
    a.send({ kind: 'start' });
    expect(a.of('start')).toHaveLength(1);
    a.send(deliverTo('Ania', mapText('late')));
    expect(a.last('rejected')?.reason).toEqual({ code: 'lobbyFilesFixed' });
    b.send({ kind: 'requestMap' });
    expect(b.last('rejected')?.reason).toEqual({ code: 'mapNotKept' });
  });

  it('keeps no map at the start that the creator replaced in the lobby', () => {
    const { a, b } = mapLobby();
    a.send(deliverTo('Ania', mapText('first')));
    a.send({ kind: 'claimSeat', player: 0 });
    b.send({ kind: 'claimSeat', player: 1 });
    const otherMap = { ...TEST_COMPATIBILITY, map: 'c'.repeat(64) };
    for (const p of [a, b]) p.send({ kind: 'setCompatibility', compatibility: otherMap });
    for (const p of [a, b]) p.send({ kind: 'setReady', ready: true });
    a.send({ kind: 'start' });
    expect(a.of('start')).toHaveLength(1);
    b.send({ kind: 'requestMap' });
    expect(b.of('blob')).toEqual([]);
    expect(b.last('rejected')?.reason).toEqual({ code: 'mapNotKept' });
  });

  it.each([
    ['delivered to a member', 'Bartek'],
    ['deposited', 'Ania'],
  ])('serves the map it kept as %s as one message object', (_, to) => {
    const { a, b, advance } = mapLobby();
    a.send(deliverTo(to, mapText('first')));
    b.send({ kind: 'requestMap' });
    advance(TRANSFER_REQUEST_COOLDOWN_MS);
    b.send({ kind: 'requestMap' });
    const [first, ...rest] = b.of('blob');
    expect(rest.length).toBeGreaterThan(0);
    for (const served of rest) expect(served).toBe(first);
  });

  it('asks the creator once for every member who wants the map and serves them all its one copy', () => {
    const { a, b, introduce } = mapLobby();
    const roomId = a.last('room')?.room.id;
    const c = introduce(TOKEN_C, 'Cezary');
    const d = introduce('token-d-0123456789ab', 'Dorota');
    for (const p of [c, d]) p.send({ kind: 'joinRoom', roomId });
    for (const p of [b, c, d]) p.send({ kind: 'requestMap' });
    expect(a.of('mapRequest')).toEqual([{ kind: 'mapRequest', from: 'Bartek' }]);
    expect([b, c, d].flatMap((p) => p.of('rejected'))).toEqual([]);
    a.send(deliverTo('Bartek', mapText('first')));
    for (const p of [b, c, d]) expect(p.of('blob').map((blob) => blob.bytes)).toEqual([mapText('first')]);
    expect(a.of('blob')).toEqual([]);
  });

  it('serves every member still waiting when the copy lands, though the one it asked for left', () => {
    const { a, b, introduce } = mapLobby();
    const c = introduce(TOKEN_C, 'Cezary');
    c.send({ kind: 'joinRoom', roomId: a.last('room')?.room.id });
    b.send({ kind: 'requestMap' });
    c.send({ kind: 'requestMap' });
    b.send({ kind: 'leaveRoom' });
    a.send(deliverTo('Ania', mapText('first')));
    expect(c.of('blob').map((blob) => blob.bytes)).toEqual([mapText('first')]);
    expect(b.of('blob')).toEqual([]);
  });

  it('asks the creator again for a member once the one it asked for left', () => {
    const { a, b, introduce, advance } = mapLobby();
    const c = introduce(TOKEN_C, 'Cezary');
    c.send({ kind: 'joinRoom', roomId: a.last('room')?.room.id });
    b.send({ kind: 'requestMap' });
    c.send({ kind: 'requestMap' });
    b.send({ kind: 'leaveRoom' });
    advance(TRANSFER_REQUEST_COOLDOWN_MS);
    c.send({ kind: 'requestMap' });
    expect(a.of('mapRequest').map((request) => request.from)).toEqual(['Bartek', 'Cezary']);
  });

  it('asks the creator again once its ask lapsed with nothing arriving, not while its copy arrives', () => {
    const { a, b, relay, advance } = mapLobby();
    b.send({ kind: 'requestMap' });
    relay.receiving(a.handle, 1);
    advance(MAP_ASK_LAPSE_MS);
    b.send({ kind: 'requestMap' });
    expect(a.of('mapRequest')).toHaveLength(1);
    relay.receiving(a.handle, 0);
    advance(TRANSFER_REQUEST_COOLDOWN_MS);
    b.send({ kind: 'requestMap' });
    expect(a.of('mapRequest')).toHaveLength(2);
  });

  it('drops the waiting members when the creator reports another map, and asks it again', () => {
    const { a, b, advance } = mapLobby();
    b.send({ kind: 'requestMap' });
    a.send({ kind: 'setCompatibility', compatibility: { ...TEST_COMPATIBILITY, map: 'c'.repeat(64) } });
    advance(TRANSFER_REQUEST_COOLDOWN_MS);
    b.send({ kind: 'requestMap' });
    expect(a.of('mapRequest')).toHaveLength(2);
  });

  it('sends the kept map to a member whose connection was replaced while it read a large message', () => {
    const { a, b, relay, introduce, advance } = mapLobby();
    a.send(deliverTo('Ania', mapText('first')));
    relay.sending(b.handle, true);
    const again = introduce(TOKEN_B, 'Bartek');
    expect(b.closed()).toBe('replaced');
    advance(TRANSFER_REQUEST_COOLDOWN_MS);
    again.send({ kind: 'requestMap' });
    expect(again.of('blob').map((blob) => blob.bytes)).toEqual([mapText('first')]);
  });

  it('sends a member the kept map again only once it has read the message it is still reading', () => {
    const { a, b, relay, advance } = mapLobby();
    a.send(deliverTo('Ania', mapText('first')));
    relay.sending(b.handle, true);
    b.send({ kind: 'requestMap' });
    expect(b.last('rejected')?.reason).toEqual({ code: 'retryTooSoon' });
    relay.sending(b.handle, false);
    advance(TRANSFER_REQUEST_COOLDOWN_MS);
    b.send({ kind: 'requestMap' });
    expect(b.of('blob')).toHaveLength(1);
  });

  it('asks the creator again once it reports another copy of the map, and not a creator it passed to', () => {
    const { a, b, advance } = mapLobby();
    a.send(deliverTo('Bartek', mapText('first')));
    a.send({ kind: 'setCompatibility', compatibility: { ...TEST_COMPATIBILITY, map: 'c'.repeat(64) } });
    b.send({ kind: 'requestMap' });
    expect(a.of('mapRequest')).toHaveLength(1);
    expect(b.of('blob')).toHaveLength(1);
    advance(TRANSFER_REQUEST_COOLDOWN_MS);
    a.send({ kind: 'leaveRoom' });
    b.send({ kind: 'requestMap' });
    expect(b.last('rejected')?.reason).toEqual({ code: 'creatorHasMap' });
  });
});

describe('the members waiting for the creator`s copy', () => {
  const LINK = { delayTicks: 2, roundTripMs: 0 };
  /** The waiting list is the relay's own memory, which nothing outside it reads. */
  const waitingOf = (transfers: LobbyTransfers) =>
    (transfers as unknown as { ask: { waiting: ReadonlySet<Member> } | null }).ask?.waiting ?? null;

  it('keeps only the members still in the room, and none once the game starts', () => {
    const creator = createMember('token-creator-0123456789', 'Ania', 0, LINK);
    const members = new Map<string, Member>([[creator.token, creator]]);
    const settings = () => ({ ...SETTINGS, mapOrigin: 'user' as const });
    const transfers = new LobbyTransfers(
      settings,
      members,
      () => creator,
      () => undefined,
    );
    for (let at = 0; at < 3; at++) {
      const member = createMember(`token-member-${at}-0123456789`, `Gracz${at}`, 0, LINK);
      members.set(member.token, member);
      transfers.requestMap(member, at * TRANSFER_REQUEST_COOLDOWN_MS);
      members.delete(member.token);
    }
    expect(waitingOf(transfers)?.size).toBe(1);
    transfers.start();
    expect(waitingOf(transfers)).toBeNull();
  });
});
