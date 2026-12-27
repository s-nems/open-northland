import type {
  ClientMessage,
  LobbyCompatibility,
  RoomSeatSetup,
  RoomSettings,
  RoomView,
} from '@open-northland/net-protocol';
import { TEST_COMPATIBILITY } from './compatibility.js';
import { type Peer, stage, TOKEN_A, TOKEN_B } from './message-stage.js';
import { FakeOfficialHost, RANKED_SETTINGS, SARACEN, VIKING } from './official-host.js';

/** Ranked rooms driven message by message, each client's report and setup sent by hand. */

type RankedRoom = RoomView & { readonly ranked: NonNullable<RoomView['ranked']> };

/** The room as `peer` last saw it. */
export function rankedRoom(peer: Peer): RankedRoom {
  const room = peer.last('room')?.room;
  if (room?.ranked === undefined) throw new Error('no ranked room');
  return { ...room, ranked: room.ranked };
}

export const rankedView = (peer: Peer) => rankedRoom(peer).ranked;
export const refusal = (peer: Peer) => peer.last('rejected')?.reason;

export function rankedStage(host = new FakeOfficialHost(), log?: Parameters<typeof stage>[1]) {
  return { ...stage(false, log, { official: host }), host };
}

/** Report the room's map, or that there is none to report yet. */
export function report(peer: Peer, change: Partial<LobbyCompatibility> = {}): void {
  const { mapRevision, ranked } = rankedRoom(peer);
  const map = ranked.mapId === null ? null : TEST_COMPATIBILITY.map;
  peer.send({
    kind: 'setCompatibility',
    compatibility: { ...TEST_COMPATIBILITY, map, ...change },
    mapRevision,
  });
}

const openSeat = (player: number): RoomSeatSetup => ({
  player,
  mode: 'idle',
  claimable: true,
  offers: ['computer', 'idle', 'absent'],
  color: player,
  authoredTribe: VIKING,
});
/** Four open seats and a camp of the map's own. */
export const RANKED_SEATS: readonly RoomSeatSetup[] = [
  ...[0, 1, 2, 3].map(openSeat),
  { player: 4, mode: 'map-ai', claimable: false, offers: ['map-ai'], color: 1, authoredTribe: SARACEN },
];

/** Send the setup `peer`'s client reads from the room's map, `change`d where a test wants it wrong. */
export function sendSetup(
  peer: Peer,
  change: { readonly settings?: Partial<RoomSettings>; readonly seats?: readonly RoomSeatSetup[] } = {},
): void {
  const { mapRevision, settings } = rankedRoom(peer);
  peer.send({
    kind: 'rankedSetup',
    mapRevision,
    settings: { ...settings, ...change.settings },
    seats: change.seats ?? RANKED_SEATS,
  });
}

export interface RankedPlan {
  /** The map the creator picks; drawn without one. */
  readonly mapId?: string;
  /** The speed the creator picks in place of the first. */
  readonly speed?: number;
  readonly password?: string;
  readonly nations?: readonly [creator: readonly number[], guest: readonly number[]];
  readonly struck?: readonly [creator: readonly string[], guest: readonly string[]];
}

const [DEFAULT_SPEED] = RANKED_SETTINGS.speeds;
const DEFAULT_NATIONS: NonNullable<RankedPlan['nations']> = [[VIKING], [SARACEN]];

/** Ania's ranked room, nobody else in it yet, her client's report in. */
export function openedRoom(plan: RankedPlan = {}, s = rankedStage()) {
  const a = s.introduce(TOKEN_A, 'Ania');
  a.send({
    kind: 'createRankedRoom',
    name: 'Wieczorem',
    ticket: s.host.ticket('Ania'),
    ...(plan.password === undefined ? {} : { password: plan.password }),
  });
  a.send({ kind: 'setNations', nations: (plan.nations ?? DEFAULT_NATIONS)[0] });
  a.send({
    kind: 'setRankedRules',
    choice: plan.mapId === undefined ? { kind: 'veto' } : { kind: 'map', mapId: plan.mapId },
    speed: plan.speed ?? DEFAULT_SPEED,
  });
  if (plan.struck !== undefined) a.send({ kind: 'veto', maps: plan.struck[0] });
  report(a);
  return { ...s, a, roomId: rankedRoom(a).id };
}

/** The same room with Bjorn in it, both reports in and nobody ready. */
export function pairedRoom(plan: RankedPlan = {}, s = rankedStage()) {
  const opened = openedRoom(plan, s);
  const b = s.introduce(TOKEN_B, 'Bjorn');
  b.send({
    kind: 'joinRoom',
    roomId: opened.roomId,
    ticket: s.host.ticket('Bjorn'),
    ...(plan.password === undefined ? {} : { password: plan.password }),
  });
  b.send({ kind: 'setNations', nations: (plan.nations ?? DEFAULT_NATIONS)[1] });
  if (plan.struck !== undefined) b.send({ kind: 'veto', maps: plan.struck[1] });
  report(b);
  return { ...opened, b };
}

/** What a player ready for the room as `peer` last saw it sends. */
export function readyWord(peer: Peer): Extract<ClientMessage, { kind: 'setReady' }> {
  return { kind: 'setReady', ready: true, rulesRevision: rankedView(peer).rulesRevision };
}

export function readyBoth(...peers: readonly Peer[]): void {
  for (const peer of peers) peer.send(readyWord(peer));
}

/** Both players ready: the room is in its setup, a map just drawn still to be reported. */
export function readiedRoom(plan: RankedPlan = {}, s = rankedStage()) {
  const paired = pairedRoom(plan, s);
  readyBoth(paired.a, paired.b);
  return paired;
}

/** The room waiting for the setups of its map, both reports of it in. */
export function settingUpRoom(plan: RankedPlan = {}, s = rankedStage()) {
  const room = readiedRoom(plan, s);
  if (plan.mapId === undefined) for (const peer of [room.a, room.b]) report(peer);
  return room;
}
