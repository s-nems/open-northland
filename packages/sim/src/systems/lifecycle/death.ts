import { MISSION_BEHAVIOUR } from '@open-northland/data';
import {
  AnimalForm,
  BonePile,
  hasMissionBehaviour,
  isFrozen,
  isWildlife,
  LeftCarcass,
  Marriage,
  Owner,
  Position,
  Rider,
  recordHumanDeath,
  Settler,
  SettlerNeeds,
  type SettlerNeedsView,
  StashedPerson,
  seatLootless,
  unitDropsLoot,
  Vehicle,
  Wedding,
  YoungAnimal,
} from '../../components/index.js';
import { eventAt } from '../../core/events.js';
import { type Fixed, ONE } from '../../core/fixed.js';
import type { Entity, World } from '../../ecs/world.js';
import { type HalfCellNode, nodeOfPosition } from '../../nav/halfcell.js';
import type { SystemContext } from '../context.js';
import { droppedOnDeathOf, scatterSpilledStock } from '../economy/goods-spill.js';
import { releaseSiteClaim } from '../economy/site-claim.js';
import { removeWorkFlag } from '../economy/work-flag.js';
import { isMinor } from '../family/households.js';
import { releaseWidowedParentsOf, settleWidowhood } from '../family/widowhood.js';
import { setLandscape } from '../landscape/edits.js';
import { releaseFromHerd } from '../livestock/herd.js';
import { animalRecord, firstLandscapeGfxOf, isSoldier, MEAT_LANDSCAPE_SLUG } from '../readviews/index.js';
import { type DeathCircumstances, isStashedSoldier, recordPersonDeath } from '../statistics/casualties.js';
import { abandonCargoRun } from '../vehicles/cargo.js';
import { abandonHaulingCart, releaseHaulingCart, releaseTradeShip } from '../vehicles/hauling-cart.js';
import { vacateSeat } from '../vehicles/movement.js';
import { needLevel } from './needs/levels.js';

// A settler's death and silent removal: a leaf below the cleanup system, so a vehicle sinking its crew
// and the cleanup reaping a vehicle do not import each other.

/** Announce a combatant's death, count it against its owner, remove it from the world, and leave its
 *  gear on the ground where it fell. The event is emitted before the destroy so its `Owner` and
 *  `Position` are still readable. Also the death a sinking ship deals its crew, passed as `sinking`. */
export function reap(
  world: World,
  ctx: SystemContext,
  e: Entity,
  sinking?: DeathCircumstances['sinking'],
): void {
  const owner = world.tryGet(e, Owner);
  const pos = world.tryGet(e, Position);
  const settler = world.tryGet(e, Settler);
  const stash = world.tryGet(e, StashedPerson);
  const animal = isWildlife(world, e) && !world.has(e, AnimalForm);
  const cause = causeOf(world.tryGet(e, SettlerNeeds) ?? stash?.needs, ctx.tick);
  ctx.events.emit({
    kind: 'settlerDied',
    entity: e,
    cause,
    player: owner?.player ?? null,
    ...(animal ? { animal: true } : {}),
    ...(isFrozen(world, e) ? { frozen: true as const } : {}),
    ...(pos !== undefined ? { at: eventAt(pos.x, pos.y) } : {}),
  });
  if (!animal) {
    const soldier =
      stash !== undefined ? isStashedSoldier(ctx.content, stash) : isSoldier(world, ctx.content, e);
    recordHumanDeath(world, owner?.player, soldier);
    const starved = cause === DEATH_CAUSE_STARVATION;
    recordPersonDeath(world, ctx, e, sinking === undefined ? { starved } : { starved, sinking });
  }
  if (!animal && pos !== undefined && !hasMissionBehaviour(world, e, MISSION_BEHAVIOUR.GHOST)) {
    layBonePile(world, ctx.tick, eventAt(pos.x, pos.y));
  }
  if (animal && pos !== undefined && settler !== undefined)
    layAnimalRemains(world, ctx, e, settler.tribe, pos);
  releaseHaulingCart(world, ctx, e); // the cart stands where its carrier fell, the load in its hold
  const dropsNothing =
    owner !== undefined && (seatLootless(world, owner.player) || !unitDropsLoot(world, owner.player));
  const loot = dropsNothing ? null : droppedOnDeathOf(world, ctx.content, e);
  releaseFromHerd(world, ctx, e);
  removeSettlerSilently(world, e);
  scatterSpilledStock(world, ctx, loot);
}

/**
 * A human leaves bones where it fell; an animal and a ghost (behaviour bit 14) leave none. Observation:
 * only humans leave bones, overruling the readable drained-cadaver REMOVE transition to landscape 81
 * `cadaver_skeleton` in `landscapetypes.ini`. Past {@link MAX_BONE_PILES} the oldest pile goes, so the
 * saved count stays bounded for a player who keeps bones forever.
 */
function layBonePile(world: World, tick: number, at: HalfCellNode): void {
  // Ids ascend with creation, so the lowest is the oldest pile.
  const oldest = world.count(BonePile) >= MAX_BONE_PILES ? world.lowestEntityWith(BonePile) : null;
  if (oldest !== null) world.destroy(oldest);
  world.add(world.create(), BonePile, { hx: at.hx, hy: at.hy, tick });
}

/**
 * Original behavior: an animal's death other than a hunter's bow kill (which lays a cadaver instead,
 * {@link LeftCarcass}) leaves a `meat` pile where it fell. Approximation: a young pile halved to zero lays
 * nothing, where the original also clears the node's standing object.
 */
function layAnimalRemains(
  world: World,
  ctx: SystemContext,
  e: Entity,
  tribe: number,
  pos: { x: Fixed; y: Fixed },
): void {
  if (world.has(e, LeftCarcass)) return;
  const size = remainsSize(
    animalRecord(ctx.content, tribe)?.maximumCadaverSize ?? 0,
    world.has(e, YoungAnimal),
  );
  if (size <= 0) return;
  const record = firstLandscapeGfxOf(ctx.content, MEAT_LANDSCAPE_SLUG);
  if (record === undefined) return;
  if (setLandscape(world, ctx, nodeOfPosition(pos.x, pos.y), record.index, size)) {
    ctx.events.emit({ kind: 'missionLandscapeChanged' });
  }
}

function remainsSize(cadaverSize: number, young: boolean): number {
  if (cadaverSize <= 0) return 0;
  const pile = Math.max(MINIMUM_REMAINS, Math.floor(cadaverSize / REMAINS_SIZE_DIVISOR));
  return young ? Math.floor(pile / YOUNG_REMAINS_DIVISOR) : pile;
}

/** Destroy a settler and settle every binding it leaves dangling. The reaper layers the death event,
 *  the statistics and what the dead drop on top of this. */
export function removeSettlerSilently(world: World, e: Entity): void {
  removeWorkFlag(world, e); // a work flag has no owner once its gatherer is gone
  releaseSiteClaim(world, e);
  const rider = world.tryGet(e, Rider);
  if (rider !== undefined && world.has(rider.vehicle, Vehicle)) vacateSeat(world, rider.vehicle, e);
  abandonCargoRun(world, e);
  releaseTradeShip(world, e);
  abandonHaulingCart(world, e);
  const marriage = world.tryGet(e, Marriage);
  const wedding = world.tryGet(e, Wedding);
  const wasMinor = isMinor(world, e);
  world.destroy(e);
  // The widowing rule needs the decedent already dead, so it settles after the destroy; a dying minor
  // is the other trigger that expires a widowed parent's carve-out.
  if (marriage !== undefined && world.isAlive(marriage.spouse)) settleWidowhood(world, marriage.spouse);
  if (wedding !== undefined && world.isAlive(wedding.partner)) world.remove(wedding.partner, Wedding);
  if (wasMinor) releaseWidowedParentsOf(world, e);
}

/** The event's cause, a render/audio hint: hunger pinned at ONE reads as starvation, everything else as
 *  combat damage. A swing that kills a settler already pinned is the accepted ambiguity there; the death
 *  statistics take the blow first. A script removing a ship at sea before the needs pass reads its crew's
 *  bars one pass early. */
function causeOf(needs: SettlerNeedsView | undefined, tick: number): string {
  return needs !== undefined && needLevel(needs, 'hunger', tick) === ONE
    ? DEATH_CAUSE_STARVATION
    : DEATH_CAUSE_DAMAGE;
}

/** Original behavior: a meat pile is `maximumcadaversize` / 3 and at least 1, then halved for a young
 *  animal (`baby_animal`), in integer division; a size of 0 leaves none. */
const REMAINS_SIZE_DIVISOR = 3;
const MINIMUM_REMAINS = 1;
const YOUNG_REMAINS_DIVISOR = 2;

/** Approximation: a bound on the bone piles a world keeps, well above what one battle leaves. */
export const MAX_BONE_PILES = 2000;

const DEATH_CAUSE_DAMAGE = 'damage';
const DEATH_CAUSE_STARVATION = 'starvation';
