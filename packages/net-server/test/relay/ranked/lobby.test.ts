import { MAX_SEED, RANKED_PAUSES, UNDRAWN_MAP_ID } from '@open-northland/net-protocol';
import { describe, expect, it } from 'vitest';
import { RANKED_SETUP_MS } from '../../../src/relay/ranked/lobby.js';
import { LOADING_STALL_MS } from '../../../src/relay/room/room.js';
import { SEATS, SETTINGS, STAGE_EPOCH_MS, TOKEN_A, TOKEN_C } from '../../support/message-stage.js';
import { BYZANTINE, EGYPT, FRANK, RANKED_SETTINGS, SARACEN, VIKING } from '../../support/ranked-host.js';
import { runningMatch } from '../../support/ranked-match.js';
import {
  openedRoom,
  pairedRoom,
  RANKED_SEATS,
  rankedRoom,
  rankedStage,
  rankedView,
  readiedRoom,
  readyBoth,
  refusal,
  report,
  sendSetup,
  settingUpRoom,
} from '../../support/ranked-room.js';

const [FIRST_COLOR, SECOND_COLOR] = [0, 4];
const POOL = ['zatoka', 'wyspa', 'brody'];
const NEWCOMER = { rating: 1500, games: 0, won: 0, lost: 0, earlyExits: 0 };
const ready = (peer: Parameters<typeof rankedView>[0]) => rankedView(peer).players.map((each) => each.ready);

describe('an open ranked room', () => {
  it('gets ready only with both players inside, their games alike and ranked play open', () => {
    const lone = openedRoom();
    readyBoth(lone.a);
    expect(refusal(lone.a)).toEqual({ code: 'opponentRequired' });

    const { a, b, host } = pairedRoom();
    report(b, { client: 'another build' });
    readyBoth(a);
    expect(refusal(a)).toMatchObject({ code: 'incompatible', nick: 'Bjorn', kind: 'client' });
    report(b);
    host.current = { ...RANKED_SETTINGS, closesAt: STAGE_EPOCH_MS };
    readyBoth(a);
    expect(refusal(a)).toEqual({ code: 'rankedClosed' });
    host.current = RANKED_SETTINGS;
    readyBoth(a, b);
    expect(rankedView(a).phase).toBe('veto');
  });

  it('compares the map of the reports once one is picked, and not before', () => {
    const random = pairedRoom();
    expect(rankedRoom(random.a).settings.world).toEqual({ kind: 'map', mapId: UNDRAWN_MAP_ID });
    expect(rankedRoom(random.a).members.map((member) => member.compatibility?.map)).toEqual([null, null]);
    readyBoth(random.a);
    expect(ready(random.b)).toEqual([true, false]);

    const picked = pairedRoom({ mapId: 'wyspa' });
    expect(rankedRoom(picked.b).settings.world).toEqual({ kind: 'map', mapId: 'wyspa' });
    report(picked.b, { map: 'c'.repeat(64) });
    readyBoth(picked.a);
    expect(refusal(picked.a)).toMatchObject({ code: 'incompatible', nick: 'Bjorn', kind: 'map' });
  });

  it('withdraws a player’s readiness with its nations, and both with the map', () => {
    const { a, b } = pairedRoom();
    readyBoth(a);
    b.send({ kind: 'setNations', nations: [FRANK] });
    expect(ready(a)).toEqual([true, false]);
    a.send({ kind: 'setNations', nations: [EGYPT, SARACEN] });
    expect(ready(a)).toEqual([false, false]);
    readyBoth(b);
    b.send({ kind: 'setRankedMap', choice: { kind: 'map', mapId: 'wyspa' } });
    expect(refusal(b)).toEqual({ code: 'creatorOnly' });
    a.send({ kind: 'setRankedMap', choice: { kind: 'map', mapId: 'forteca' } });
    expect(refusal(a)).toEqual({ code: 'mapNotInPool', mapId: 'forteca' });
    expect(ready(a)).toEqual([false, true]);
    a.send({ kind: 'setRankedMap', choice: { kind: 'map', mapId: 'wyspa' } });
    expect(ready(a)).toEqual([false, false]);
    expect(rankedView(b)).toMatchObject({ choice: { kind: 'map', mapId: 'wyspa' }, mapId: 'wyspa' });
  });

  it('shows the stakes once they are known for these two, and drops them with one of them', () => {
    const { a, b, relay, host } = pairedRoom();
    expect(host.stakesAsked).toEqual([['account-ania', 'account-bjorn']]);
    expect(rankedView(a).stakes).toBeNull();
    const stake = { win: 9, loss: 9 };
    relay.rankedStakes({
      stakes: { 'account-ania': stake, 'account-cezary': stake },
      standings: { 'account-ania': NEWCOMER, 'account-cezary': NEWCOMER },
    });
    expect(rankedView(a).stakes).toBeNull();
    const stakes = { 'account-ania': { win: 14, loss: 16 }, 'account-bjorn': { win: 16, loss: 13 } };
    relay.rankedStakes({ stakes, standings: { 'account-ania': NEWCOMER, 'account-bjorn': NEWCOMER } });
    expect(rankedView(b).stakes).toEqual(stakes);
    b.send({ kind: 'leaveRoom' });
    expect(rankedView(a).stakes).toBeNull();
  });

  it('asks anew when points moved, a player who waits alone included, and shows what it hears', () => {
    const { a, b, relay, host, advance } = pairedRoom();
    host.stakesAsked.length = 0;
    relay.rankedPointsMoved(['account-cezary']);
    expect(host.stakesAsked).toEqual([]);
    relay.rankedPointsMoved(['account-bjorn']);
    b.send({ kind: 'leaveRoom' });
    relay.rankedPointsMoved();
    expect(host.stakesAsked).toEqual([['account-ania', 'account-bjorn'], ['account-ania']]);
    const now = { rating: 1423, games: 4, won: 1, lost: 3, earlyExits: 2 };
    relay.rankedStakes({ stakes: null, standings: { 'account-ania': now } });
    expect(rankedView(a).players).toMatchObject([{ name: 'Ania', ...now }]);
    advance(1);
    expect(relay.rankedRooms()).toMatchObject([{ ranked: { account: 'account-ania', rating: 1423 } }]);
  });

  it('keeps the numbers of a match under way', () => {
    const { a, relay, host } = runningMatch();
    host.stakesAsked.length = 0;
    relay.rankedPointsMoved();
    expect(host.stakesAsked).toEqual([]);
    relay.rankedStakes({ stakes: null, standings: { 'account-ania': { ...NEWCOMER, rating: 1423 } } });
    expect(rankedView(a).players).toMatchObject([{ rating: 1500 }, { rating: 1500 }]);
  });

  it('stays open for the player who remains, who becomes the creator', () => {
    const { a, b, introduce, host, roomId } = pairedRoom();
    readyBoth(b);
    a.send({ kind: 'leaveRoom' });
    expect(rankedRoom(b).creator).toBe('Bjorn');
    expect(rankedView(b)).toMatchObject({ phase: 'open', players: [{ nick: 'Bjorn', ready: false }] });
    b.send({ kind: 'setRankedMap', choice: { kind: 'map', mapId: 'brody' } });
    const c = introduce(TOKEN_C, 'Cezary');
    c.send({ kind: 'joinRoom', roomId, ticket: host.ticket('Cezary'), nations: [VIKING] });
    expect(rankedView(c).players.map((player) => player.nick)).toEqual(['Bjorn', 'Cezary']);
  });

  it.each([
    { kind: 'claimSeat', player: 0 },
    { kind: 'claimSeat', player: null },
    { kind: 'setSeat', player: 0, color: 3 },
    { kind: 'moveMember', nick: 'Bjorn', player: null },
    { kind: 'banMember', nick: 'Bjorn' },
    { kind: 'setSettings', settings: { name: 'x', seed: 1, rules: SETTINGS.rules, speed: 1 } },
    { kind: 'changeMap', settings: SETTINGS, seats: SEATS },
    { kind: 'start' },
    { kind: 'kick', player: 1, yes: true },
    { kind: 'clock', speed: 1 },
    { kind: 'blob', type: 'map', mapRevision: 0, to: 'Bjorn', tick: null, bytes: 'YQ==' },
  ])('refuses $kind even to its creator', (message) => {
    const { a, b } = pairedRoom();
    const before = rankedRoom(b);
    a.send(message);
    expect(a.of('rejected')).toEqual([
      { kind: 'rejected', of: message.kind, reason: { code: 'rankedFixed' } },
    ]);
    expect(rankedRoom(b)).toEqual(before);
  });
});

describe('the settings of the day', () => {
  it('reach an open room, which withdraws readiness and drops nations no longer played', () => {
    const { a, b, host, advance } = pairedRoom({ nations: [[EGYPT, VIKING], [SARACEN]] });
    readyBoth(a);
    host.current = { ...RANKED_SETTINGS, nations: [VIKING, FRANK], pool: RANKED_SETTINGS.pool.slice(0, 2) };
    advance(1);
    expect(rankedView(a)).toMatchObject({
      mapPool: ['zatoka', 'wyspa'],
      nationPool: [VIKING, FRANK],
      vetoes: 0,
      setback: null,
    });
    expect(rankedView(a).players).toMatchObject([
      { ready: false, nationsChosen: true, nations: [VIKING] },
      { ready: false, nationsChosen: false },
    ]);
    for (const peer of [a, b]) report(peer);
    readyBoth(b);
    expect(refusal(b)).toEqual({ code: 'nationsRequired' });
  });

  it('turn a picked map that left the pool into a random one, and say so', () => {
    const { a, b, host, advance } = pairedRoom({ mapId: 'brody' });
    host.current = { ...RANKED_SETTINGS, pool: RANKED_SETTINGS.pool.slice(0, 2) };
    advance(1);
    for (const peer of [a, b])
      expect(rankedView(peer)).toMatchObject({
        choice: { kind: 'random' },
        mapId: null,
        setback: { code: 'mapLeftPool', mapId: 'brody' },
      });
    a.send({ kind: 'setRankedMap', choice: { kind: 'map', mapId: 'wyspa' } });
    expect(rankedView(b).setback).toBeNull();
  });

  it('pass a room by once its vetoes have begun', () => {
    const { a, b, host, advance } = readiedRoom();
    host.current = { ...RANKED_SETTINGS, accepting: false, pool: RANKED_SETTINGS.pool.slice(0, 1) };
    advance(1);
    expect(rankedView(a).mapPool).toEqual(POOL);
    host.draws = [1];
    a.send({ kind: 'veto', maps: ['zatoka'] });
    b.send({ kind: 'veto', maps: [] });
    expect(rankedView(a)).toMatchObject({ phase: 'setup', mapId: 'brody' });
  });
});

describe('the vetoes', () => {
  it('are final, few enough and of the pool', () => {
    const { a, b } = readiedRoom();
    a.send({ kind: 'veto', maps: ['zatoka', 'wyspa'] });
    expect(refusal(a)).toEqual({ code: 'tooManyVetoes', most: 1 });
    a.send({ kind: 'veto', maps: ['forteca'] });
    expect(refusal(a)).toEqual({ code: 'mapNotInPool', mapId: 'forteca' });
    a.send({ kind: 'veto', maps: ['zatoka'] });
    a.send({ kind: 'veto', maps: ['wyspa'] });
    expect(refusal(a)).toEqual({ code: 'vetoSent' });
    for (const message of [
      { kind: 'setReady', ready: false },
      { kind: 'setNations', nations: [FRANK] },
      { kind: 'setRankedMap', choice: { kind: 'map', mapId: 'wyspa' } },
    ]) {
      a.send(message);
      expect(refusal(a)).toEqual({ code: 'rankedPhase' });
    }
    expect(rankedView(b)).toMatchObject({ phase: 'veto', players: [{ decided: true }, { decided: false }] });
  });

  it('leave the draw the maps nobody struck', () => {
    const { a, b, host } = readiedRoom();
    a.send({ kind: 'veto', maps: ['wyspa'] });
    b.send({ kind: 'veto', maps: ['zatoka'] });
    expect(host.drawnBelow).toEqual([1]);
    expect(rankedView(a).mapId).toBe('brody');
    expect(rankedRoom(b)).toMatchObject({
      settings: { world: { kind: 'map', mapId: 'brody' }, rules: { peace: 45 }, speed: 3 },
    });
  });

  it('end with their time, a silent player striking nothing', () => {
    const { a, b, host, advance } = readiedRoom();
    b.send({ kind: 'veto', maps: ['zatoka'] });
    advance(RANKED_SETTINGS.vetoMs - 1);
    b.send({ kind: 'veto', maps: [] });
    expect(rankedView(a)).toMatchObject({ phase: 'veto', endsInMs: RANKED_SETTINGS.vetoMs });
    advance(1);
    expect(host.drawnBelow).toEqual([2]);
    expect(rankedView(a)).toMatchObject({ phase: 'setup', mapId: 'wyspa', endsInMs: RANKED_SETUP_MS });
  });

  it('are fewer in a pool two full lists could empty', () => {
    const s = rankedStage();
    s.host.current = { ...RANKED_SETTINGS, vetoes: 2 };
    expect(rankedView(readiedRoom({}, s).a)).toMatchObject({ phase: 'veto', vetoes: 1 });

    const small = rankedStage();
    small.host.current = { ...RANKED_SETTINGS, pool: RANKED_SETTINGS.pool.slice(0, 2) };
    expect(rankedView(readiedRoom({}, small).a)).toMatchObject({ phase: 'setup', vetoes: 0 });
  });
});

describe('what the players keep from each other', () => {
  /** A whole start with a struck map and a choice of nations on either side. */
  const secretStart = () => {
    const log: unknown[] = [];
    const s = rankedStage(undefined, (event, fields) => log.push([event, fields]));
    const nations = [
      [EGYPT, BYZANTINE],
      [FRANK, SARACEN],
    ] as const;
    const room = readiedRoom({ nations }, s);
    room.a.send({ kind: 'veto', maps: ['zatoka'] });
    return { ...room, log };
  };

  it('no message, refusal or log line tells which map was struck', () => {
    const { a, b, log } = secretStart();
    b.send({ kind: 'veto', maps: ['zatoka', 'wyspa'] });
    b.send({ kind: 'veto', maps: ['wyspa'] });
    for (const peer of [a, b]) report(peer);
    for (const peer of [a, b]) sendSetup(peer);
    expect(b.of('start')).toHaveLength(1);
    // The pool lists every map; beyond it neither player nor the log hears of a struck one.
    const heard = [...a.sent, ...b.sent].map((message) =>
      message.kind === 'room' && message.room.ranked !== undefined
        ? { ...message.room, ranked: { ...message.room.ranked, mapPool: [] } }
        : message,
    );
    expect(JSON.stringify([heard, log])).not.toMatch(/zatoka|wyspa/);
  });

  it('nobody sees the other’s nations before the start, nor how many there are', () => {
    const { a, b, log } = secretStart();
    b.send({ kind: 'veto', maps: [] });
    for (const [peer, nations] of [
      [a, [EGYPT, BYZANTINE]],
      [b, [FRANK, SARACEN]],
    ] as const) {
      for (const { room } of peer.of('room')) {
        for (const player of room.ranked?.players ?? []) {
          expect(player.nationsChosen).toBe(true);
          expect(player.nations).toEqual(
            player.nick === (peer === a ? 'Ania' : 'Bjorn') ? nations : undefined,
          );
        }
        expect(room.seats).toEqual([]);
      }
      expect(peer.of('rankedStart')).toEqual([]);
    }
    expect(JSON.stringify(log)).not.toMatch(/nation/);
  });
});

describe('the setup of the drawn map', () => {
  it('waits for a report of the new map and both setups', () => {
    const { a, b } = readiedRoom();
    const before = rankedRoom(a).mapRevision;
    for (const peer of [a, b]) peer.send({ kind: 'veto', maps: [] });
    expect(rankedRoom(a).mapRevision).toBe(before + 1);
    expect(rankedRoom(a).members.map((member) => member.compatibility)).toEqual([null, null]);
    report(a);
    for (const peer of [a, b]) sendSetup(peer);
    expect(a.of('start')).toEqual([]);
    report(b);
    expect(a.of('start')).toHaveLength(1);
  });

  it('ignores a setup made for the map before', () => {
    const { a, b } = settingUpRoom();
    const { mapRevision, settings } = rankedRoom(a);
    sendSetup(b);
    a.send({ kind: 'rankedSetup', mapRevision: mapRevision - 1, settings, seats: RANKED_SEATS });
    expect(a.of('rejected')).toEqual([]);
    expect(a.of('start')).toEqual([]);
    expect(rankedView(a).phase).toBe('setup');
  });

  const tribeless = RANKED_SEATS.map(({ authoredTribe: _tribe, ...seat }) => seat);
  it.each([
    ['another map', { settings: { world: { kind: 'map', mapId: 'forteca' } } }],
    ['another speed', { settings: { speed: 1 } }],
    ['other rules', { settings: { rules: SETTINGS.rules } }],
    ['another seed', { settings: { seed: 5 } }],
    ['a saved game', { settings: { initialSave: { fingerprint: 'e'.repeat(64), tick: 7 } } }],
    ['a missing seat', { seats: RANKED_SEATS.filter((seat) => seat.player !== 1) }],
    [
      'a seat nobody may take',
      { seats: RANKED_SEATS.map((seat) => ({ ...seat, claimable: seat.claimable && seat.player > 1 })) },
    ],
    ['seats without a choice of nation', { seats: tribeless }],
    [
      'a seat that cannot stay empty',
      { seats: RANKED_SEATS.map((seat) => (seat.player === 3 ? { ...seat, offers: ['idle'] } : seat)) },
    ],
  ] as const)('refuses a setup with %s, and both see whose', (_what, change) => {
    const { a, b } = settingUpRoom({ mapId: 'brody' });
    // The change is wrong on purpose where its shape is not the setup's own.
    sendSetup(b, change as Parameters<typeof sendSetup>[1]);
    for (const peer of [a, b]) {
      expect(rankedView(peer)).toMatchObject({
        phase: 'open',
        setback: { code: 'setupRefused', nick: 'Bjorn' },
        endsInMs: null,
      });
      expect(ready(peer)).toEqual([false, false]);
    }
  });

  it('falls back when the two games read the map differently', () => {
    const { a, b } = settingUpRoom();
    sendSetup(a);
    sendSetup(b, { settings: { options: { ct1: 2 } } });
    for (const peer of [a, b])
      expect(rankedView(peer)).toMatchObject({
        phase: 'open',
        mapId: null,
        setback: { code: 'setupDiffers' },
      });
    expect(rankedRoom(a).settings.world).toEqual({ kind: 'map', mapId: UNDRAWN_MAP_ID });
  });

  it('falls back at once when a player has no such map', () => {
    const { a, b } = readiedRoom();
    for (const peer of [a, b]) peer.send({ kind: 'veto', maps: [] });
    report(b, { map: null });
    expect(rankedView(a).setback).toMatchObject({ code: 'incompatible', nick: 'Bjorn', reason: 'missing' });
  });

  it('falls back when a player’s setup does not come in time, and starts on a second try', () => {
    const { a, b, advance } = settingUpRoom();
    sendSetup(a);
    advance(RANKED_SETUP_MS);
    expect(rankedView(a).setback).toEqual({ code: 'setupTimedOut', nick: 'Bjorn' });
    for (const peer of [a, b]) report(peer);
    readyBoth(a, b);
    expect(rankedView(b)).toMatchObject({ phase: 'veto', setback: null });
    for (const peer of [a, b]) peer.send({ kind: 'veto', maps: [] });
    for (const peer of [a, b]) report(peer);
    for (const peer of [a, b]) sendSetup(peer);
    expect(a.of('start')).toHaveLength(1);
  });

  it('ends with a player who leaves, for whom the room waits again', () => {
    const { a, b } = settingUpRoom();
    a.send({ kind: 'leaveRoom' });
    expect(rankedRoom(b)).toMatchObject({
      creator: 'Bjorn',
      settings: { world: { mapId: UNDRAWN_MAP_ID } },
      ranked: { phase: 'open', setback: { code: 'leftBeforeStart', nick: 'Ania' } },
    });
  });
});

describe('the ranked start', () => {
  const [ANIA_ON_THREE, SECOND_NATION, FIRST_NATION, SEED] = [1, 1, 0, 77];
  const started = () => {
    const room = settingUpRoom({
      mapId: 'brody',
      nations: [
        [VIKING, EGYPT],
        [SARACEN, FRANK],
      ],
    });
    // The pair [2, 3], the side that gives Ania its second seat, a nation each, the seed.
    room.host.draws = [1, ANIA_ON_THREE, SECOND_NATION, FIRST_NATION, SEED];
    for (const peer of [room.a, room.b]) sendSetup(peer);
    return room;
  };

  it('seats the players where the draw says, in fixed colours, with everyone else out', () => {
    const { a, b, host } = started();
    expect(host.drawnBelow).toEqual([2, 2, 2, 2, MAX_SEED + 1]);
    const session = {
      world: { kind: 'map', mapId: 'brody' },
      seed: SEED,
      speed: 3,
      duel: true,
      seats: [
        { player: 0, mode: 'absent', color: 0 },
        { player: 1, mode: 'absent', color: 1 },
        { player: 2, mode: 'human', color: FIRST_COLOR, tribe: SARACEN },
        { player: 3, mode: 'human', color: SECOND_COLOR, tribe: EGYPT },
        { player: 4, mode: 'map-ai', color: 1 },
      ],
    };
    expect(a.last('start')?.session).toMatchObject({ ...session, localSeat: 3 });
    expect(b.last('start')?.session).toMatchObject({ ...session, localSeat: 2 });
    expect(rankedRoom(a)).toMatchObject({ state: 'running', ranked: { phase: 'playing' } });
    expect(rankedView(a).players.map((player) => player.pausesLeft)).toEqual([RANKED_PAUSES, RANKED_PAUSES]);
  });

  it('reveals the seats and nations right before the start, again to a player who returns', () => {
    const { a, b, relay, introduce, host } = started();
    const reveal = {
      kind: 'rankedStart',
      matchId: host.matches[0]?.matchId,
      mapId: 'brody',
      players: [
        { nick: 'Ania', seat: 3, nation: EGYPT },
        { nick: 'Bjorn', seat: 2, nation: SARACEN },
      ],
    };
    const order = (sent: readonly { readonly kind: string }[]) =>
      sent.map(({ kind }) => kind).filter((kind) => kind === 'rankedStart' || kind === 'start');
    for (const peer of [a, b]) {
      expect(peer.of('rankedStart')).toEqual([reveal]);
      expect(order(peer.sent)).toEqual(['rankedStart', 'start']);
    }
    relay.disconnect(a.handle);
    const back = introduce(TOKEN_A, 'Ania');
    expect(back.of('rankedStart')).toEqual([reveal]);
    expect(order(back.sent)).toEqual(['rankedStart', 'start']);
    expect(back.last('start')?.session.localSeat).toBe(3);
  });

  it('ends the room when a player’s boot stalls, handing no seat over', () => {
    const { a, b, advance, relay } = started();
    a.send({ kind: 'loaded', tick: 0, world: 0 });
    advance(LOADING_STALL_MS);
    for (const peer of [a, b]) {
      expect(peer.last('error')?.reason).toEqual({ code: 'loadingTimedOut', nick: 'Bjorn' });
      expect(peer.of('kicked')).toEqual([]);
    }
    expect(relay.roomCount).toBe(0);
  });
});
