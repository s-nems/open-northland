import type { Fixed } from '../core/fixed.js';
import { defineComponent, type Entity, type World } from '../ecs/world.js';
import type { NodeId } from '../nav/terrain/index.js';
import type { BlowShare } from '../systems/progression/experience.js';
import type { MilitaryMode } from '../systems/readviews/stances.js';

/**
 * An entity's hitpoints. Whole integers rather than fixed point: `animaltypes.ini` `hitpoints_adult` runs
 * 200..20000 and damage is an integer join, so the pool and its `hitpoints <= 0` death test stay exact.
 */
export const Health = defineComponent<{ hitpoints: number; max: number }>('Health', 'combat');

/**
 * A combatant's worn armor class - the `[armortype]` tier (`ArmorType.typeId`, 1..4 in base data) whose
 * materialType selects the attacker's damage column in the `weapontypes` x `armortypes` join, and whose
 * `blockingValue` comes off every blow after the hit direction multiplier. Original behavior.
 */
export const Armor = defineComponent<{ armorClass: number }>('Armor', 'combat');

/**
 * A combatant's wielded weapon. `weaponTypeId` is tribe-scoped - a `typeId` like 2 = "fist" recurs once per
 * tribe - so it resolves against the settler's own tribe. The `weapontypes` damage and reach params are
 * extracted; which settler holds which weapon is an approximation.
 */
export const Weapon = defineComponent<{ weaponTypeId: number }>('Weapon', 'combat');

/** The one writer of {@link Weapon}: `e` wields the weapon row `weaponTypeId` of its tribe, or nothing. */
export function setWornWeapon(world: World, e: Entity, weaponTypeId: number | null): void {
  if (weaponTypeId === null) world.remove(e, Weapon);
  else if (world.has(e, Weapon)) world.mut(e, Weapon).weaponTypeId = weaponTypeId;
  else world.add(e, Weapon, { weaponTypeId });
}

/**
 * A provoked animal's anger timer: an `animaltypes.ini` `getangry` species that is not `aggressive` fights
 * back until `until`, the tick (`hit tick + angryGameTime`) the anger lapses on.
 */
export const Anger = defineComponent<{ until: number }>('Anger', 'combat', { simOnly: true });

/**
 * An animal's flight from a blow. A herd leader runs from `from`, the node its attacker struck from, to
 * `dest`, null until the flight is aimed; a follower runs after its fleeing leader, `dest` naming the leader's
 * destination it last aimed at. Separate from {@link Fleeing}, which the stance ladder owns - an unowned
 * animal carries no stance.
 */
export const Frightened = defineComponent<{
  from: NodeId;
  dest: NodeId | null;
  /** A scatter from an enemy scout: the animal picks among the best flight points by its id, so animals
   *  standing together run different ways. Absent for a flight from a blow. */
  scatter?: true | undefined;
}>('Frightened', 'combat');

/**
 * A hunter's empty-search breather: skip prey acquisition until the `until` tick. A cost throttle only -
 * the hunting ground is far wider than a soldier's sight band.
 */
export const HuntRest = defineComponent<{ until: number }>('HuntRest', 'combat', { simOnly: true });

/**
 * A hunter's committed prey: the animal it stays on until the kill instead of re-picking the nearest each
 * tick. Never outlives the carrier's {@link Engagement}. `needBreakAt` is the tick before which a pressing
 * need does not stop the hunt again, absent until the first break.
 */
export const HuntFocus = defineComponent<{ target: Entity; needBreakAt?: number }>('HuntFocus', 'combat', {
  simOnly: true,
});

/**
 * Present while a unit chases an enemy, and while an owned one trades blows - the marker the planner's
 * ownership gate reads to leave it to combat. `repathAt` is the tick throttling the chase's re-path. `stall`
 * counts consecutive refused routes toward one target. `target` is the enemy an owned combatant holds until
 * its stance lets it go or a strictly nearer one turns up. `waiting` marks a chaser standing where routing
 * parked it short of its cell, until a node nearer the front frees. All three are absent (never null) when
 * unset, so an engagement without them keeps its serialized shape.
 */
export const Engagement = defineComponent<{
  repathAt: number;
  stall?: { target: Entity; routes: number } | undefined;
  target?: Entity | undefined;
  waiting?: boolean | undefined;
}>('Engagement', 'combat');

/** A fresh {@link Engagement} with every key present in one order, so the engagements a pass reads share
 *  one hidden class. An undefined key hashes and saves as absent, so the shape is invisible to state. */
export function engagementRecord(
  repathAt: number,
  target?: Entity,
): {
  repathAt: number;
  stall: { target: Entity; routes: number } | undefined;
  target: Entity | undefined;
  waiting: boolean | undefined;
} {
  return { repathAt, stall: undefined, target, waiting: undefined };
}

/** One given-up enemy: the entity, and the tick it stops being skipped. */
export interface UnreachableTarget {
  readonly target: Entity;
  readonly until: number;
}

/**
 * The enemies this combatant's chase gave up as sealed off by buildings, skipped by its target acquisition
 * until they lapse. A bounded FIFO like the economy's `UnreachableGoals`.
 */
export const UnreachableTargets = defineComponent<{ entries: readonly UnreachableTarget[] }>(
  'UnreachableTargets',
  'combat',
  { simOnly: true },
);

/**
 * A combatant's military stance - the {@link MilitaryMode} the CombatSystem reads to decide
 * auto-engagement, stamped owned-only. `anchorCell` is the place the unit returns to: the DEFEND or IGNORE
 * leash anchor, or where an ATTACK fighter walks back after a fight (`keepsAnchor`). Null in every other
 * mode, and until a spawn, trade change or order sets one.
 */
export const Stance = defineComponent<{ mode: MilitaryMode; anchorCell: NodeId | null }>('Stance', 'combat');

/**
 * A struck unit's run from a blow, distinct from the persistent {@link Stance}. `blow` is the node the blow
 * came from whose run is still owed, held while a clip has the runner; absent (never null) once the run is
 * issued, and the marker goes when the runner arrives.
 */
export const Fleeing = defineComponent<{
  blow?: NodeId | undefined;
}>('Fleeing', 'combat');

/**
 * A combatant posted to a defensive building and standing on it; `returnTo` is the doorstep it walked in
 * from. The marker is not proof of position - every read confirms it against the settler's tile.
 * Approximation: `houses.ini` posts bow soldiers to the towers, but what manning one does is unreadable.
 */
export const Garrison = defineComponent<{ post: Entity; returnTo: { x: Fixed; y: Fixed } }>(
  'Garrison',
  'combat',
);

/**
 * An attack order on an owned combatant: it chases `target` regardless of sight radius until the target dies
 * or stops being a valid target, then reverts to auto-engagement. A move order or a profession change
 * supersedes it. `breach` marks a wall taken on because it barred the way: the order lets go when a wall
 * of its line falls and returns to `resume`, the player's target, or to the march when that is null.
 * `enemy` marks a fighter's own breach instead, walled off from that enemy: no player order, so the unit's
 * stance still governs it. `stand` is the near-side node dealt to this breaker, null when none was free.
 * `leash` bounds a defender's chase: the order lets go once its target strays more than `radius` map
 * points from `at` (`conflict/leash.ts`); absent (never null) on every other order. `assault` marks an
 * order that lets its fighter turn aside to first-tier enemies on its way and take the target up again
 * (`turnsAsideUnder`); absent (never false) on a plain one, which holds on its target and strikes another
 * enemy only from where the bodies hold it short of its approach (`conflict/chase.ts`).
 */
export const AttackOrder = defineComponent<{
  target: Entity;
  breach?: { resume: Entity | null; stand: NodeId | null; enemy?: Entity | undefined };
  leash?: AttackLeash | undefined;
  assault?: true | undefined;
}>('AttackOrder', 'combat');

/** Where a leashed {@link AttackOrder} is held from, and how far (map points) its target may stray. */
export interface AttackLeash {
  at: NodeId;
  radius: number;
}

/**
 * A projectile in flight - a first-class entity carrying a `Position` advanced each tick toward the point
 * frozen at release. Original behavior: a shot is aimed at a point, not at a victim, and on landing it
 * strikes whatever stands there, its damage resolved then against that victim's armor. A shooter that died
 * meanwhile still lands its arrow.
 */
export const Projectile = defineComponent<{
  source: Entity;
  /** The victim the shot was loosed at; it is struck first when it stands where the shot lands. Null for a
   *  siege shot aimed at a map point. */
  target: Entity | null;
  /** The shooter's player, whose own units and those of its friends and neutrals a shot passes over unless
   *  it {@link hitSelf}; null for an unowned shooter. */
  player: number | null;
  /** The weapon strikes its own side too (`hitself`, the catapults). */
  hitSelf: boolean;
  /** The weapon strikes everything on the landing point and its six neighbours (`damagetype 2`, the
   *  catapults), where any other shot strikes the first thing there. */
  area: boolean;
  /** The weapon's `damagevalue` table, keyed by armor material. Original behavior: a shot lands its column
   *  as it stands, with none of the shooter's experience. */
  damage: Readonly<Record<string, number>>;
  /** The weapon's `soundtype_Hit` table, keyed by armor material. */
  hitSounds: Readonly<Record<string, number>>;
  /** Keys the fight-XP bucket; `null` grants no fight XP. */
  weaponMainType: number | null;
  /** The attack cadence in ticks the shot stands for, which its landing earns by blow time: the shooter's
   *  attack clip, a vehicle's attack clip, or a building's per-occupant shot period. */
  blowTicks: number;
  /** Which of the shooter's clip's attack events loosed the shot, so a clip of several shots earns its
   *  blow time once; absent, the shot stands for the whole cadence. */
  blowShare?: BlowShare | undefined;
  /** The weapon's `soundtype_NoHit` table by ground logic type: what a shot that strikes nothing plays
   *  where it comes down. Carried whole and handed on with the miss event, because the sim navigates
   *  terrain classes and never sees the landscape under the landing node. */
  missSounds: Readonly<Record<string, number>>;
  munitionType: number;
  /** The release point: the render's ballistic-arc start, the flight's start and where the landing blow
   *  comes from. */
  originX: Fixed;
  originY: Fixed;
  /** Where the shot comes down, frozen at release. Sim flight and render presentation share this one
   *  chord. */
  aimX: Fixed;
  aimY: Fixed;
  /** The defence-mode building that fired the shot itself, read only by the render. */
  cover: Entity | null;
  /** The tick the string was loosed on; the flight rests at the bow through it, so a shot is observable at
   *  its launch point. */
  launchTick: number;
  /** The tick the shot comes down and strikes: {@link launchTick} plus its flight time. */
  landTick: number;
  /** A siege shot's burst on its landing node, `null` for a shot that strikes one thing where it lands. A
   *  burst strikes everything there, whatever its side. */
  impact: ProjectileImpact | null;
}>('Projectile', 'combat');

/** What a ground-burst shot carries beyond the damage tables every shot holds. */
export interface ProjectileImpact {
  /** The weapon's `smokelifetime`: how long the smoke its landing raises lingers at most, or `null` for a
   *  weapon that raises none. Read only by the presentation, through the `groundBurst` event. */
  smokeTicks: number | null;
}

/**
 * A fallen human's bones, on the half-cell node it died on since `tick`. No rule reads it: the pile is
 * saved state so a loaded game shows the bones it had, and the presentation fades it by age.
 */
export const BonePile = defineComponent<{ hx: number; hy: number; tick: number }>('BonePile', 'combat');
