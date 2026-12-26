import {
  GateControl,
  mapAiRuns,
  ownerOf,
  Palisade,
  Position,
  UnderConstruction,
} from '../../components/index.js';
import type { Command } from '../../core/commands/index.js';
import { insertSortedById, removeSortedById } from '../../core/sorted-id.js';
import type { ChangeFeed, Entity, World } from '../../ecs/world.js';
import { nodeOfPosition } from '../../nav/halfcell.js';
import type { System } from '../context.js';
import { EnemyProximity } from './enemy-near.js';
import { setPalisadeGate } from './index.js';

export { GATE_ENEMY_NEAR_POINTS } from './enemy-near.js';

interface GateList {
  readonly feed: ChangeFeed;
  readonly gates: Entity[];
}
const lists = new WeakMap<World, GateList>();
const gateId = (e: Entity): number => e;

function gatesOf(world: World): readonly Entity[] {
  let list = lists.get(world);
  const derive = (): Entity[] =>
    world.canonicalQuery(Palisade).filter((e) => world.get(e, Palisade).gate !== null);
  if (list === undefined) {
    list = { feed: world.watchChanges([Palisade], []), gates: derive() };
    lists.set(world, list);
    world.registerCacheVerifier('controlledGateList', () => {
      const held = gatesOf(world),
        fresh = derive();
      return held.length === fresh.length && held.every((e, i) => e === fresh[i])
        ? []
        : ['controlledGateList is stale'];
    });
  }
  const { gates } = list;
  if (
    list.feed.drain((e) => {
      const gate = world.tryGet(e, Palisade)?.gate;
      removeSortedById(gates, e, gateId);
      if (gate != null) insertSortedById(gates, e, gateId);
    })
  )
    gates.splice(0, gates.length, ...derive());
  return gates;
}

export function setPalisadeGateMode(
  world: World,
  command: Extract<Command, { kind: 'setPalisadeGateMode' }>,
): void {
  const gate = world.tryGet(command.palisade, Palisade)?.gate;
  if (gate == null || world.has(command.palisade, UnderConstruction)) return;
  world.add(command.palisade, GateControl, { mode: command.mode });
}

/** A seat's scripted map AI adopts its existing and newly built gates, without a first-turn gate limit.
 * Original behavior: the map AI works the gates, so a seat the map `AI_Disable`s leaves them as placed.
 * An explicit order owns the policy from then on, including when an occupied passage must retry. */
export const gateControlSystem: System = (world, ctx) => {
  if (ctx.terrain === undefined) return;
  let threats: EnemyProximity | undefined;
  for (const e of gatesOf(world)) {
    if (world.has(e, UnderConstruction) || !world.has(e, Position)) continue;
    const owner = ownerOf(world, e);
    let control = world.tryGet(e, GateControl);
    if (control === undefined && owner !== undefined && mapAiRuns(world, owner)) {
      world.add(e, GateControl, { mode: 'automatic' });
      control = world.get(e, GateControl);
    }
    if (control === undefined) continue;
    let open = control.mode === 'open';
    if (control.mode === 'automatic') {
      open = true;
      if (owner !== undefined) {
        if (threats === undefined) threats = new EnemyProximity(world, ctx, ctx.terrain);
        const p = world.get(e, Position);
        const { hx, hy } = nodeOfPosition(p.x, p.y);
        open = !threats.near(owner, hx, hy);
      }
    }
    if (world.get(e, Palisade).gate?.open !== open) {
      setPalisadeGate(world, ctx, { kind: 'setPalisadeGate', palisade: e, open }, true);
    }
  }
};
