import { RANKED_COUNTDOWN_MS, TICK_MS } from '@open-northland/net-protocol';
import { RETURN_SNAPSHOT_MAX_TICKS } from '../../src/relay/snapshots/resync.js';
import { ackThrough, type MessageStage, type Peer } from './message-stage.js';
import { type RankedPlan, sendSetup, settingUpRoom } from './ranked-room.js';

/** Ranked matches driven message by message, from their start on. */

const LOADED = { kind: 'loaded', tick: 0, world: 0 } as const;

export const tickOf = (peer: Peer): number => peer.last('frame')?.tick ?? 0;

/** Move the clock with the peers answering pings and keeping up with every frame, and with those in `idling`
 *  there and acknowledging nothing. */
export function play(
  s: Pick<MessageStage, 'advance'>,
  peers: readonly Peer[],
  ms: number,
  idling: readonly Peer[] = [],
): void {
  for (let elapsed = 0; elapsed < ms; elapsed += TICK_MS) {
    s.advance(TICK_MS);
    for (const peer of [...peers, ...idling]) peer.send({ kind: 'pong', t: peer.last('ping')?.t ?? 0 });
    for (const peer of peers) {
      const { ackedTick = 0, world = 0 } = peer.handle.member ?? {};
      ackThrough(peer, ackedTick + 1, tickOf(peer), undefined, world);
    }
  }
}

export const idle = (s: Pick<MessageStage, 'advance'>, peers: readonly Peer[], ms: number): void =>
  play(s, [], ms, peers);

/** The peer's world runs every frame it has and is over there, won by `winner`; the tick it ended on. */
export function endWorld(peer: Peer, winner: number): number {
  const tick = tickOf(peer);
  ackThrough(peer, (peer.handle.member?.ackedTick ?? 0) + 1, tick);
  peer.send({ kind: 'finish', tick, hash: 'abcd1234', world: 0, duel: { winner, by: 'defeat' } });
  return tick;
}

type Stage = Parameters<typeof settingUpRoom>[1];
const ON_ZATOKA: RankedPlan = { mapId: 'zatoka' };

/** Seats, nations and map revealed, and neither world loaded yet. */
export function startedMatch(plan = ON_ZATOKA, s?: Stage) {
  const room = settingUpRoom(plan, s);
  room.a.send({ kind: 'chat', text: 'glhf' });
  for (const peer of [room.a, room.b]) sendSetup(peer);
  return room;
}

export function loadedMatch(plan = ON_ZATOKA, s?: Stage) {
  const room = startedMatch(plan, s);
  for (const peer of [room.a, room.b]) peer.send(LOADED);
  return room;
}

export function runningMatch(plan = ON_ZATOKA, s?: Stage) {
  const room = loadedMatch(plan, s);
  play(room, [room.a, room.b], RANKED_COUNTDOWN_MS + TICK_MS);
  return room;
}

/** Long enough into it that a player back without a world is given a copy instead of every frame. */
export function longMatch(plan = ON_ZATOKA) {
  const room = runningMatch(plan);
  play(room, [room.a, room.b], RETURN_SNAPSHOT_MAX_TICKS * TICK_MS);
  return room;
}
