import { RANKED_COUNTDOWN_MS, TICK_MS } from '@open-northland/net-protocol';
import { RETURN_SNAPSHOT_MAX_TICKS } from '../../src/relay/snapshots/resync.js';
import { ackThrough, type MessageStage, type Peer } from './message-stage.js';
import { type RankedPlan, sendSetup, settingUpRoom } from './ranked-room.js';

/** Ranked matches driven message by message, from their start on. */

const LOADED = { kind: 'loaded', tick: 0, world: 0 } as const;

/** Move the clock with the peers answering pings and keeping up with every frame. */
export function play(s: Pick<MessageStage, 'advance'>, peers: readonly Peer[], ms: number): void {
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

const ON_ZATOKA: RankedPlan = { mapId: 'zatoka' };

/** Seats, nations and map revealed, and neither world loaded yet. */
export function startedMatch(plan = ON_ZATOKA, s?: Parameters<typeof settingUpRoom>[1]) {
  const room = settingUpRoom(plan, s);
  room.a.send({ kind: 'chat', text: 'glhf' });
  for (const peer of [room.a, room.b]) sendSetup(peer);
  return room;
}

export function loadedMatch(plan = ON_ZATOKA) {
  const room = startedMatch(plan);
  for (const peer of [room.a, room.b]) peer.send(LOADED);
  return room;
}

export function runningMatch(plan = ON_ZATOKA) {
  const room = loadedMatch(plan);
  play(room, [room.a, room.b], RANKED_COUNTDOWN_MS + TICK_MS);
  return room;
}

/** Long enough into it that a player back without a world is given a copy instead of every frame. */
export function longMatch(plan = ON_ZATOKA) {
  const room = runningMatch(plan);
  play(room, [room.a, room.b], RETURN_SNAPSHOT_MAX_TICKS * TICK_MS);
  return room;
}
