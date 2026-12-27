import { defineComponent, type Entity } from '../../ecs/world.js';
import type { NodeId } from '../../nav/terrain/index.js';

/**
 * Marks a {@link Resource} node that is a sown field, faithful to the original's field-farming vocabulary
 * (`goodtypes.ini` wheat: `atomicForPlanting 34` / `atomicForCultivating 35` / `atomicForHarvesting 29`,
 * `isProducedOnMapFlag 1`; the growth states are the `landscapetypes.ini` `wheat (growing)` lane,
 * `maximumValency 5`). Sown at `stage` 1 with `Resource.remaining` 0 - that gate is what keeps every
 * generic harvest scan off an unripe field - and ripe at the top stage, where `Resource.remaining` becomes
 * `yieldUnits` so the reap swing drops the whole yield as a {@link GroundDrop} sheaf pile and removes the
 * field. A field below its top stage is thirsty. A map-placed field and one whose farm was razed have no
 * farm and are available to a farmer working within reach of them.
 *
 * A field blocks neither walking nor building - it carries a {@link ResourceFootprint} declaring empty
 * walk/build areas, which is how the original's wheat landscape reads (`allowedonland 1`, no block areas).
 */
export const Crop = defineComponent<{
  goodType: number;
  /** The standing farm that sowed this field; null for a field placed on the map or left by a razed farm. */
  farm: Entity | null;
  /** Current growth stage, 1..`stages`; a watering steps it once, and only a watering does. */
  stage: number;
  /** Total growth stages (the content `farming.stages`, snapshotted at sow). */
  stages: number;
  /** Units the ripe field releases (the content `farming.yieldPerField`, snapshotted at sow). */
  yieldUnits: number;
}>('Crop', 'economy');

/**
 * A farmer's in-flight field intent - which node its current farm action (reap / sheaf pickup / sow / water)
 * targets. Stamped when the drive issues the action and removed on replan, so it exists exactly while the
 * farmer is walking to or swinging at the target. Its one purpose is work division: every live task joins
 * the tick's claim set, so a second farmer never picks the same crop or sheaf from another work cell.
 */
export const FarmTask = defineComponent<{
  /** The farm workplace the action serves (the `byFarm` sow-count key). */
  farm: Entity;
  /** The claimed half-cell work stance, or the free node being sown. */
  node: NodeId;
  /** Crop or sheaf being worked; absent for a free sow node. */
  target?: Entity;
  /** True for a sow intent - it reserves one of the farm's crew-scaled field slots while in flight. */
  sow: boolean;
}>('FarmTask', 'economy', { simOnly: true });

/**
 * A {@link Crop} field cut off from its farm - no work stance is both unblocked and routable from the farm's
 * door. The field is destroyed once the state holds for a sustained span, returning its `maxFields` slot to
 * the plot.
 */
export const StrandedField = defineComponent<{
  /** Tick the sweep first observed the field cut off; cleared the moment a route exists again. */
  since: number;
}>('StrandedField', 'economy');

/**
 * A settler that has stepped inside a building, shed the moment nothing holds it in. Mostly a render fact -
 * the render hides the settler and it steps back out the tick work appears (observation: the original's
 * off-duty workers wait inside the house, not at the door). Several drives also read it as the is-inside
 * test.
 */
export const Resting = defineComponent<{
  /** The completed building the settler is inside. */
  at: Entity;
}>('Resting', 'settlers');
