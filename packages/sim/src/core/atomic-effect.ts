import type { EquipCategory } from '@open-northland/data';
import type { WalkDirection } from '../components/movement.js';
import type { HaulingLift } from '../components/vehicle.js';
import type { Entity } from '../ecs/world.js';
import type { NodeId } from '../nav/terrain/index.js';

/** The effect an atomic action applies on completion. */
export type AtomicEffect =
  | { readonly kind: 'move'; readonly to: { x: number; y: number } }
  | { readonly kind: 'harvest'; readonly resource: Entity; readonly goodType: number }
  /** The swing a gatherer plays right after a counted stroke that left `resource` standing: the same
   *  clip again, landing nothing and wearing nothing, the node still its claim. Original behavior;
   *  `atomics/stroke-cadence.ts`. */
  | { readonly kind: 'harvestFollowThrough'; readonly resource: Entity }
  | {
      readonly kind: 'fish';
      readonly swarm: Entity;
      /** The adjacent water point selected with the shore; the catch reuses its continent and range. */
      readonly water: NodeId;
      readonly goodType: number;
      readonly repeatsLeft: number;
      readonly phase: 'cast' | 'retry' | 'result';
    }
  | {
      readonly kind: 'pickup';
      readonly goodType: number;
      readonly amount: number;
      /** The store the goods come out of, or null for a sourceless pickup (the goods appear on the
       *  settler's back). Goods are conserved: a pickup `from` a store removes exactly what it adds to
       *  the carrier. */
      readonly from: Entity | null;
    }
  | { readonly kind: 'pileup'; readonly store: Entity }
  /** A trader lifts one unit of `goodType` off `from`'s shelf: into its hands at a house its cart stands
   *  by, else straight into its hold, the cart beside a ground pile or its hands. */
  | { readonly kind: 'tradeLoad'; readonly from: Entity; readonly goodType: number }
  /** A trader sets one unit of `goodType` onto `store`'s shelf, out of its hands or else its hold. */
  | { readonly kind: 'tradeUnload'; readonly store: Entity; readonly goodType: number }
  /** A trader moves one unit of `goodType` from its hauling cart or hands into `vehicle`, its pinned
   *  ship, at the door. */
  | { readonly kind: 'tradeShipStow'; readonly vehicle: Entity; readonly goodType: number }
  /** A trader moves one unit of `goodType` out of `vehicle`, its pinned ship, into its hauling cart or
   *  hands at the door. */
  | { readonly kind: 'tradeShipFetch'; readonly vehicle: Entity; readonly goodType: number }
  /** A posted carrier with a standing hauling cart lifts one unit of `goodType` off `from`: into its hands
   *  at a house, straight into the cart beside a ground pile. */
  | { readonly kind: 'haulLoad'; readonly from: Entity; readonly goodType: number }
  /** A posted carrier with a standing hauling cart sets one unit of `goodType` into `store`, out of its
   *  hands or else the cart. */
  | { readonly kind: 'haulUnload'; readonly store: Entity; readonly goodType: number }
  /** A puller come to a house with its hauling cart in hand halts a moment, then stands the cart down:
   *  for `lift`, or parked with none. */
  | { readonly kind: 'cartHalt'; readonly lift: HaulingLift | null }
  /** A puller at its standing hauling cart `vehicle` sets what its hands hold into the hold. */
  | { readonly kind: 'cartStow'; readonly vehicle: Entity }
  /** A puller at its standing hauling cart `vehicle` lifts one unit of `goodType` out of the hold. */
  | { readonly kind: 'cartFetch'; readonly vehicle: Entity; readonly goodType: number }
  /** A vehicle's carrier sets the unit on its back into `vehicle`'s hold at the door, the unit it booked
   *  there when it set out (`CargoRun`). A hold that stopped wanting it, or filled up, refuses the unit,
   *  which stays on the carrier's back with its booking dropped. */
  | { readonly kind: 'vehicleLoad'; readonly vehicle: Entity }
  /** A vehicle's carrier lifts one unit of `goodType` out of `vehicle`'s hold onto its back at the door,
   *  the unit whose booking it dropped when it set out. An emptied line yields nothing. */
  | { readonly kind: 'vehicleUnload'; readonly vehicle: Entity; readonly goodType: number }
  | { readonly kind: 'produce'; readonly recipeOutput: number }
  | {
      readonly kind: 'eat';
      readonly goodType: number;
      /** The store the unit came off (a stockpile the eater stands on), or null for a unit the eater
       *  carried. The unit left its source as the clip began; the clip's own events feed the eater. */
      readonly from: Entity | null;
    }
  /** The settler drinks one sip of the draught of `goodType` in its misc `slot` on the eat clip, whose own
   *  food events pay nothing: the draught's restore lands on completion, and a slot that no longer holds
   *  it gives nothing. */
  | { readonly kind: 'drink'; readonly slot: number; readonly goodType: number }
  /** The settler sleeps: its clip's `event <at> 1 <delta>` pulses take the rest off its `fatigue`. No
   *  goods are consumed. */
  | { readonly kind: 'sleep' }
  /** The settler prays: its clip's `event <at> 4 <delta>` pulses take the prayer off its `piety`. It runs
   *  it at a prayer site or inside a home whose holy fire burns. */
  | { readonly kind: 'pray' }
  /** The settler runs one drill repetition inside a barracks, charged against the errand's remaining
   *  drill time. Nothing else accrues: the TRAINING bucket grants no experience. */
  | { readonly kind: 'exercise' }
  /** A soldier runs one coin-drill repetition inside barracks `house`, charged against his paid term: the
   *  term's coin left `house`'s shelf as it started, and its points land as it is served
   *  (`drives/coin-drill-coins.ts`). The clip's own coin and training events pay nothing. */
  | { readonly kind: 'coinDrill'; readonly house: Entity }
  /** The settler swings at `target`, landing a blow that takes hitpoints off it, clamped at 0. A
   *  `target` with no `Health` is a no-op. */
  | {
      readonly kind: 'attack';
      readonly target: Entity;
      /** A melee blow's base against `target`: the weapon's `damagevalue[targetMaterial]` column, before
       *  the hit's own modifiers and the striker's raises. A ranged swing resolves its own on contact. */
      readonly damage: number;
      /** Every attack-event frame; an event lands one blow. Empty means a bound clip with no hit event;
       *  omitted means no bound clip, which uses one completion-frame fallback blow. */
      readonly hitFrames?: readonly number[];
      /** An animal clip's forward events: each frame steps one map point along `direction`, the heading
       *  toward `target` as the swing began. Wildlife keeps no facing, so the swing carries it. */
      readonly lunge?: { readonly frames: readonly number[]; readonly direction: WalkDirection };
      /** `WeaponType.mainType`, which keys the fight-experience bucket; omitting it accrues no fight XP. */
      readonly weaponMainType?: number;
      /** The sound-bank group id the landed blow plays (`weapon.soundtype_Hit[targetMaterial]`); absent,
       *  the blow lands silently, as when the weapon lists no entry for that material. */
      readonly hitSoundType?: number;
      /** The melee weapon's reach in half-cell nodes, re-checked at the hit frame: a target that stepped
       *  beyond it during the swing takes no damage. Absent means no reach check. */
      readonly maxRange?: number;
      /** Present for a ranged swing: at each hit frame a projectile of this ammunition class and travel speed
       *  flies toward `target` instead of the blow landing in place. It strikes whatever stands where it
       *  comes down, resolving the weapon's `damage` and `hitSounds` columns against that victim; a shot
       *  that strikes nothing thuds by the ground's logic type through `missSounds`. */
      readonly projectile?: {
        readonly munitionType: number;
        readonly speed: number;
        /** The shot strikes its own side too (`hitself`). */
        readonly hitSelf: boolean;
        /** The shot strikes everything on the landing point and its six neighbours (`damagetype 2`). */
        readonly area: boolean;
        readonly damage: Readonly<Record<string, number>>;
        readonly hitSounds: Readonly<Record<string, number>>;
        readonly missSounds: Readonly<Record<string, number>>;
      };
    }
  /** A builder's construction swing at `site`: advances the site's builder-work `labor` by the steps the
   *  builder's experience and tool are worth, capped at the delivered fraction. No goods move here; the
   *  visible `Building.built` is derived from `min(labor, deliveredFraction)`. */
  | { readonly kind: 'construct'; readonly site: Entity }
  /** A builder's repair swing at a damaged building `site`: the build clip, restoring the hitpoints the
   *  builder's experience and tool are worth. No goods move. */
  | { readonly kind: 'repair'; readonly site: Entity }
  /** The scout's build-guide swing completed: a signpost owned by the swinging scout's player appears at
   *  half-cell node `(x, y)`. Observation: one hammer strike, instant, no materials. The spot is
   *  re-validated at application, and an illegal spot means the swing whiffs. */
  | { readonly kind: 'erectSignpost'; readonly x: number; readonly y: number }
  /** The settler's open-chest clip completed: `chest` hands out its contents and vanishes. A chest gone
   *  meanwhile whiffs. */
  | { readonly kind: 'openChest'; readonly chest: Entity }
  /** A farmer's sowing swing plants a `goodType` crop field for `farm` at free field node `(x, y)`
   *  (half-cell coords); a node taken since the planner chose it plants nothing. Growth parameters
   *  resolve from the good's content `farming` block at apply time. */
  | {
      readonly kind: 'sow';
      readonly farm: Entity;
      readonly goodType: number;
      readonly x: number;
      readonly y: number;
    }
  /** A hungry settler eats the serving it picked off a wild bush as the clip began, which left the bush
   *  bare; the eat clip's own events feed the forager. No stored or carried good is consumed and no job
   *  or tool is needed. */
  | { readonly kind: 'forage' }
  /** A farmer's watering (the original's cultivate atomic) steps `crop` and every field on its six lattice
   *  neighbours one growth stage; nothing else grows a field. Approximation: the reach is not readable. A
   *  target already reaped or gone waters nothing; a ripe field in reach stands. */
  | { readonly kind: 'water'; readonly crop: Entity }
  /** A breeder's slaughter swing at its farm's door: the animal of `species` is already gone, and the
   *  clip's own `PUT_GOOD_IN_STOCK` frames put the wares in `farm` as it plays. */
  | { readonly kind: 'slay'; readonly farm: Entity; readonly species: number }
  /** The settler sets its whole carried load down on its own tile, spilling any remainder over the
   *  `MAX_GROUND_STACK` cap onto the nearest free walkable nodes. No good is lost. */
  | { readonly kind: 'drop' }
  /** The settler lifts one unit of `goodType` out of the store or pile `from` straight into equipment
   *  slot (`group`, `slot`). A fresh swapped-out good moves onto the back for stowing and a part-used
   *  one is destroyed; otherwise goods are conserved, and a source gone or emptied mid-swing whiffs. */
  | {
      readonly kind: 'equip';
      readonly from: Entity;
      readonly goodType: number;
      readonly group: EquipCategory;
      readonly slot: number;
    }
  /** The settler takes the good in equipment slot (`group`, `slot`) off at the stow store `sink`, so the
   *  item stays visibly worn for the walk there. A fresh unit deposits into `sink`; a part-used one is
   *  destroyed in place with `sink` null. An already-empty slot whiffs. */
  | {
      readonly kind: 'unequip';
      readonly group: EquipCategory;
      readonly slot: number;
      readonly sink: Entity | null;
    }
  | { readonly kind: 'idle' }
  /** A critical hit's stun: occupancy like `idle`, told apart so a viewer can mark the stunned body. */
  | { readonly kind: 'stunned' }
  /** Frozen solid: occupancy like `stunned`. `pose` is the clip the ice caught the body in, for a viewer
   *  to hold; absent when it ran none. */
  | { readonly kind: 'frozen'; readonly pose?: FrozenPose };

/** A clip stopped `elapsed` ticks into its `duration`, with the span of its own clock when the atomic
 *  ran it at a pace (`CurrentAtomic.clipTicks`). */
export interface FrozenPose {
  readonly atomicId: number;
  readonly elapsed: number;
  readonly duration: number;
  readonly clipTicks?: number;
}
