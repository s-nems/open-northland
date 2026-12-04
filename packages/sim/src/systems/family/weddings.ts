import {
  Female,
  Marriage,
  ownerOf,
  PathRequest,
  Position,
  Residence,
  Sheltering,
  Wedding,
} from '../../components/index.js';
import { eventAt } from '../../core/events.js';
import type { Entity, World } from '../../ecs/world.js';
import { nodeOfPosition } from '../../nav/halfcell.js';
import type { TerrainGraph } from '../../nav/terrain/index.js';
import type { SystemContext } from '../context.js';
import { stopAtNextNode } from '../movement/nav-state.js';
import { atomicDuration } from '../readviews/animations.js';
import { settlerIdentity } from '../readviews/index.js';
import {
  approachPartner,
  driveMirroredPairs,
  haltBeside,
  pauseForOwnedWalks,
  standsBeside,
  startPairedAtomics,
} from '../rendezvous.js';
import { atomicHoldsSettler } from '../settlers/atomics/busy.js';
import { stepOut } from '../settlers/indoors.js';
import { celebrateWedding } from './celebration.js';
import { settleIn } from './households.js';

/** The paired kiss atomic ids - `logicdefines.inc` `KISS = 20` / `KISSED = 21`, bound per tribe in
 *  `tribetypes.ini` (`setatomic 5 20 "..._woman_kiss"` / `setatomic 6 21 "..._civilist_kissed"`). */
export const KISS_ATOMIC_ID = 20;
export const KISSED_ATOMIC_ID = 21;

/** Stamp a {@link Wedding} on both halves of a freshly-matched pair. */
export function startWedding(world: World, seeker: Entity, partner: Entity): void {
  world.add(seeker, Wedding, { partner, kissing: false });
  world.add(partner, Wedding, { partner: seeker, kissing: false });
}

/**
 * Move a freshly-wed pair into one home: a married couple is a single household, one `homeSize` family
 * slot. A homeless partner joins the housed one; two separately-housed partners settle in the wife's
 * home, since homes anchor on women (see `widowhood.ts`). Without it a settler married after being
 * assigned a house stays a one-person household and `makeChild` never finds the couple together
 * (observed original behaviour: a married couple cohabits).
 */
function coHouseNewlyweds(world: World, a: Entity, b: Entity, tick: number): void {
  const [wife, husband] = world.has(b, Female) ? [b, a] : [a, b];
  const wifeHome = world.tryGet(wife, Residence)?.home;
  const husbandHome = world.tryGet(husband, Residence)?.home;
  if (wifeHome !== undefined && husbandHome !== wifeHome) settleIn(world, husband, wifeHome, tick);
  else if (husbandHome !== undefined && wifeHome === undefined) settleIn(world, wife, husbandHome, tick);
}

/** Cancel `e`'s wedding on both sides (partner death, unreachable partner). No marriage results. */
function cancelWedding(world: World, e: Entity): void {
  const w = world.tryGet(e, Wedding);
  if (w !== undefined && world.isAlive(w.partner)) world.remove(w.partner, Wedding);
  world.remove(e, Wedding);
}

/** Drive every wedding one tick. Pairs are processed once, from the lower entity id (canonical). */
export function driveWeddings(world: World, ctx: SystemContext, terrain: TerrainGraph | undefined): void {
  driveMirroredPairs(
    world,
    Wedding,
    (e, partner) => e < partner,
    (e) => cancelWedding(world, e),
    (a, b) => drivePair(world, ctx, terrain, a, b),
  );
}

function drivePair(
  world: World,
  ctx: SystemContext,
  terrain: TerrainGraph | undefined,
  a: Entity,
  b: Entity,
): void {
  // A partner claimed by a shelter must not be walked back out to a wedding spot, and the ceremony is a
  // one-shot pairing, not a standing order to resume later.
  if (world.has(a, Sheltering) || world.has(b, Sheltering)) {
    cancelWedding(world, a);
    return;
  }
  const busyA = atomicHoldsSettler(world, a);
  const busyB = atomicHoldsSettler(world, b);
  if (world.get(a, Wedding).kissing) {
    // The planner leaves a Wedding settler alone, so the kiss atomics run to completion.
    if (busyA || busyB) return;
    world.remove(a, Wedding);
    world.remove(b, Wedding);
    world.add(a, Marriage, { spouse: b, child: null });
    world.add(b, Marriage, { spouse: a, child: null });
    coHouseNewlyweds(world, a, b, ctx.tick);
    celebrateWedding(world, ctx, a, b);
    const p = world.get(a, Position);
    ctx.events.emit({
      kind: 'settlersMarried',
      a,
      b,
      player: ownerOf(world, a) ?? null,
      at: eventAt(p.x, p.y),
    });
    return;
  }
  if (busyA || busyB) return; // let a running action finish first
  // A player order, flight or fight on either partner holds the approach without cancelling it, and a
  // failed route under that owner is its own. Approximation: the original's handling is unconfirmed.
  if (pauseForOwnedWalks(world, terrain, a, b)) return;
  // A craft worker remained inside to finish its batch. The ceremony and the walk both happen outdoors.
  stepOut(world, a);
  stepOut(world, b);
  const pa = world.tryGet(a, Position);
  const pb = world.tryGet(b, Position);
  if (pa === undefined || pb === undefined) {
    cancelWedding(world, a);
    return;
  }
  const na = nodeOfPosition(pa.x, pa.y);
  const nb = nodeOfPosition(pb.x, pb.y);
  if (world.tryGet(a, PathRequest)?.failed === true || world.tryGet(b, PathRequest)?.failed === true) {
    approachPartner(world, ctx, a, b, nb, () => cancelWedding(world, a));
    return;
  }
  if (terrain !== undefined && stopAtNextNode(world, b)) return;
  if (standsBeside(na, nb)) {
    if (terrain !== undefined && haltBeside(world, terrain, a)) return;
    // Both play the paired kiss on one clock: the longer of the two bound clips.
    const duration = Math.max(
      atomicDuration(ctx.content, settlerIdentity(world, ctx.content, a), KISS_ATOMIC_ID),
      atomicDuration(ctx.content, settlerIdentity(world, ctx.content, b), KISSED_ATOMIC_ID),
    );
    startPairedAtomics(world, a, KISS_ATOMIC_ID, b, KISSED_ATOMIC_ID, duration);
    world.mut(a, Wedding).kissing = true;
    world.mut(b, Wedding).kissing = true;
    return;
  }
  // Apart or on one node: the lower id walks and the higher waits, whoever issued `marry` (canonical).
  approachPartner(world, ctx, a, b, nb, () => cancelWedding(world, a));
}
