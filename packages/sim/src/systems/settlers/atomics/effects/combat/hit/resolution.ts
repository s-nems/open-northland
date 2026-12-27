import { ANIMAL_FLAG, HOUSE_BEHAVIOUR, type WeaponArrowBlock } from '@open-northland/data';
import {
  Age,
  AnimalForm,
  FatalBlow,
  frostFromDamage,
  Health,
  hasAnimalFlag,
  hasHouseBehaviour,
  isFrozen,
  isWildlife,
  ownerOf,
  Person,
  Position,
  recordHumanKill,
  recordPlayerAttack,
  type SettlerIdentity,
  SettlerProgress,
  UNOWNED_KEY,
} from '../../../../../../components/index.js';
import type { AtomicEffect } from '../../../../../../core/atomic-effect.js';
import { eventAt } from '../../../../../../core/events.js';
import type { Fixed } from '../../../../../../core/fixed.js';
import type { Entity, World } from '../../../../../../ecs/world.js';
import { deckShipOf } from '../../../../../conflict/deck-archers.js';
import { raiseHitAlarm } from '../../../../../conflict/hit-alarm.js';
import { isInvulnerableHuman } from '../../../../../conflict/invulnerable.js';
import { noteOffence } from '../../../../../conflict/offenders.js';
import { combatTargetNode } from '../../../../../conflict/target-node.js';
import { isStructureTarget } from '../../../../../conflict/targeting.js';
import { attackClipTiming } from '../../../../../conflict/weapons.js';
import type { SystemContext } from '../../../../../context.js';
import { markStructureDamaged } from '../../../../../economy/repair.js';
import { type DealtBlow, frostOnHitPctOf, woundBearer } from '../../../../../equipment/index.js';
import { atWar, ownersAtPeace } from '../../../../../match/peace.js';
import { ruledBlowDamage } from '../../../../../match/strength-rules.js';
import {
  type BlowShare,
  fightUnitsWith,
  grantBlowTakenExperience,
  grantFightExperience,
  WHOLE_CLIP,
} from '../../../../../progression/index.js';
import { trySettlerIdentity } from '../../../../../readviews/index.js';
import { hexNodeDistance } from '../../../../../spatial/metric.js';
import { entityNode } from '../../../../../spatial/nodes.js';
import { atomicClipSounds, type SoundingAtomic } from '../../../sound-cue.js';
import { rolledArrowBlock } from './arrow-block.js';
import { spawnCarcasses } from './carcass.js';
import { landedDamage } from './damage.js';
import { launchProjectile } from './projectile-launch.js';
import { collectCriticalSwingBreak, collectHitReaction, type PendingHitReaction } from './reaction.js';
import { provokeHostility, reactToBlowOnAnimal, turnOnAttacker } from './reactions.js';

/**
 * Resolve an `attack` swing at its ATTACK-event frame, the mid-animation hit; `share` says which of the
 * clip's attack events it is. A ranged swing launches a projectile that resolves on contact; a melee swing
 * whiffs if the target stepped beyond `effect.maxRange` since the swing started, else lands the blow.
 * Authored: a swing begun before its two sides made peace whiffs too, or {@link provokeHostility} would
 * undo the peace.
 */
export function resolveAttackHit(
  world: World,
  ctx: SystemContext,
  attacker: Entity,
  atomic: SoundingAtomic,
  effect: Extract<AtomicEffect, { kind: 'attack' }>,
  pendingReactions: PendingHitReaction[],
  share: BlowShare,
): void {
  if (effect.projectile !== undefined) {
    launchProjectile(world, ctx, attacker, effect, share);
    return;
  }
  // Before the reach check, so a whiff is heard too; a clip that sounds its own swing is left to do so.
  const swingFrom = world.tryGet(attacker, Position);
  if (swingFrom !== undefined && !atomicClipSounds(world, ctx, attacker, atomic)) {
    ctx.events.emit({ kind: 'combatSwing', attacker, at: eventAt(swingFrom.x, swingFrom.y) });
  }
  // Without a node graph or a `maxRange` the blow always lands on a live target.
  if (
    ctx.terrain !== undefined &&
    effect.maxRange !== undefined &&
    meleeTargetOutOfReach(world, ctx, attacker, effect)
  ) {
    return;
  }
  if (!atWar(world, ownerOf(world, attacker), ownerOf(world, effect.target))) return;
  const blow = { ...effect, blowShare: share };
  resolveCombatHit(world, ctx, attacker, effect.target, blow, pendingReactions, 'melee');
}

/** The blow a melee swing or a landing projectile delivers: the weapon's column for the victim, the striker's weapon class for the fight-experience
 *  bucket, and the impact sound the weapon lists for the victim's material. `from` is where the blow
 *  comes from, which a person's hit direction reads: a shot's release point, or the striker's own
 *  position when absent. `vehicleShot` marks a vehicle's stone, which the commander's amulets do not
 *  raise. `blowTicks` is a shot's attack cadence (`Projectile.blowTicks`); a melee blow reads its striker's
 *  attack clip instead. `blowShare` is the blow's share of that clip, the whole clip when absent. `side` is
 *  a shot's side (`Projectile.player`), whose damage rule scales the blow; a melee blow reads its striker's
 *  owner. */
export interface LandingBlow {
  readonly damage: number;
  readonly side?: number | null;
  readonly vehicleShot?: boolean;
  readonly blowTicks?: number;
  readonly blowShare?: BlowShare;
  readonly weaponMainType?: number | null;
  readonly hitSoundType?: number | null;
  readonly from?: { readonly x: Fixed; readonly y: Fixed };
  readonly frostOnHitPct?: number;
}

/**
 * Whether a melee swing's target has stepped beyond the weapon's reach since the swing started. Uses the
 * same map-point metric the CombatSystem's engage check uses, so a target that stayed put never
 * spuriously whiffs. A target with no live `Position` counts as out of reach.
 */
function meleeTargetOutOfReach(
  world: World,
  ctx: SystemContext,
  attacker: Entity,
  effect: Extract<AtomicEffect, { kind: 'attack' }>,
): boolean {
  const terrain = ctx.terrain;
  if (terrain === undefined || effect.maxRange === undefined) return false; // caller-gated; keep types honest
  // Guarding the attacker too keeps `entityNode`'s `world.get` from throwing on one that lost its Position.
  if (world.tryGet(attacker, Position) === undefined) return true;
  if (world.tryGet(effect.target, Position) === undefined) return true;
  // Measuring to the target's combat node, the nearest wall cell for a building, matches the whiff band to
  // the reach the swing engaged within.
  const attackerNode = entityNode(world, terrain, attacker);
  const dist = hexNodeDistance(
    terrain,
    attackerNode,
    combatTargetNode(world, ctx, terrain, attackerNode, effect.target),
  );
  return dist > effect.maxRange;
}

export interface HitDamage {
  readonly damage: number;
  readonly targetMaxHealth: number;
  /** The striker's critical hit came up for this blow. */
  readonly critical?: true;
  readonly targetIdentity?: SettlerIdentity;
  readonly frozen?: true;
}

/** An arrow the victim's weapon blocked: it landed as a blow of no damage. */
export interface BlockedArrow {
  readonly blocked: WeaponArrowBlock;
}

const NO_DAMAGE: DealtBlow = { damage: 0, critical: false };

/**
 * Land one combat blow, shared by a melee swing at its ATTACK frame and a ranged projectile on contact so
 * the two cannot drift. {@link landedDamage} turns `blow.damage` into the hitpoints taken, on contact;
 * returns its wound, the {@link BlockedArrow} when the victim's weapon blocked a shot, or null when computed
 * damage is non-positive. Every shot but a vehicle's stone is an arrow, which the victim may block
 * ({@link rolledArrowBlock}): it then lands as a blow that does no damage.
 * Original behavior: only a living human striker's amulets count, so a defence-mode building's shot
 * carries none. Reaching 0 hitpoints is dead; `cleanupSystem` reaps the corpse at the end of the tick. A dead
 * attacker is tolerated, since a dead archer's arrow still lands. A `collateral` blow, a siege burst on a side
 * not at war with the shooter, wounds as any other but provokes no stance change and records no attack.
 */
export function resolveCombatHit(
  world: World,
  ctx: SystemContext,
  attacker: Entity,
  target: Entity,
  blow: LandingBlow,
  pendingReactions: PendingHitReaction[],
  source: 'melee' | 'projectile' | 'collateral',
): HitDamage | BlockedArrow | null {
  // Children are immune until growth removes Age, including collateral projectile hits.
  // Original behavior reported by the owner; not independently verified in the running original.
  if (world.has(target, Age)) return null;
  // A lobby peace spares its members every blow from each other, and so provokes no stance change either.
  // A shot outliving its shooter has no owner here; the flight keys the peace on its recorded side.
  if (ownersAtPeace(world, attacker, target)) return null;
  // A target felled earlier this tick still holds its Health until cleanup reaps it: a blow there lands on a
  // corpse, which earns nothing and provokes no one, the same as a shot that is never loosed at one.
  const pool = world.tryGet(target, Health);
  if (pool === undefined || pool.hitpoints <= 0) return null;
  const from = blow.from ?? world.tryGet(attacker, Position);
  const weaponMainType = blow.weaponMainType ?? undefined;
  // A melee blow draws on its striker's fight experience as it lands; a shot draws on none.
  const experience = source === 'melee' ? world.tryGet(attacker, SettlerProgress)?.experience : undefined;
  const fightUnits = experience === undefined ? 0 : fightUnitsWith(experience, weaponMainType);
  const arrow = source !== 'melee' && blow.vehicleShot !== true;
  const blocked = arrow ? rolledArrowBlock(world, ctx, target, from) : undefined;
  const landed =
    blocked !== undefined
      ? NO_DAMAGE
      : landedDamage(world, ctx, attacker, target, blow.damage, from, blow.vehicleShot !== true, fightUnits);
  // The damage rule scales what the blow takes after armor, amulets and the critical roll.
  const side = blow.side === undefined ? ownerOf(world, attacker) : (blow.side ?? undefined);
  const damage = ruledBlowDamage(world, side, landed.damage);
  // A blow counts as damaging by its damage value, before a script's shield. Original behavior: a blow that
  // does no damage is silent, earns nothing and is no attack on the victim's side.
  const dealtDamage = damage > 0;
  const dealt = shielded(world, ctx, target) ? 0 : Math.max(0, damage);
  const identity = trySettlerIdentity(world, ctx.content, target);
  const wound: HitDamage = {
    damage: Math.min(pool.hitpoints, dealt),
    targetMaxHealth: pool.max,
    ...(landed.critical ? { critical: true as const } : {}),
    ...(identity === undefined ? {} : { targetIdentity: { ...identity } }),
    ...(isFrozen(world, target) ? { frozen: true as const } : {}),
  };
  // Ranged hits do not emit this, because `projectileSystem` announces its own `projectileHit`.
  if (source === 'melee' && dealtDamage) {
    const at = world.tryGet(target, Position);
    if (at !== undefined) {
      const attackerPlayer = ownerOf(world, attacker);
      ctx.events.emit({
        kind: 'combatHit',
        ...wound,
        attacker,
        ...(attackerPlayer !== undefined ? { attackerPlayer } : {}),
        target,
        at: eventAt(at.x, at.y),
        ...(weaponMainType !== undefined ? { weaponMainType } : {}),
        ...(blow.hitSoundType != null ? { soundType: blow.hitSoundType } : {}),
        ...(isStructureTarget(world, target) ? { structure: true } : {}),
      });
    }
  }
  // A script-shielded target still hears the blow and still turns on its attacker; only its pool is
  // spared here, as starvation spares it in the needs pass.
  if (dealt > 0) {
    woundBearer(world, ctx, target, dealt);
    markStructureDamaged(world, ctx, target);
  }
  // Original behavior: a struck beast turns angry and a struck person reacts whatever the damage. The
  // struck side answers a deck bowman's shot at his ship, the only body of him on the map.
  const striker = deckShipOf(world, ctx, attacker) ?? attacker;
  reactToBlowOnAnimal(world, ctx, striker, target);
  if (dealtDamage && source !== 'collateral') provokeHostility(world, ctx, attacker, target);
  turnOnAttacker(world, ctx, striker, target);
  raiseHitAlarm(world, ctx, striker, target);
  const struckSide = ownerOf(world, target);
  if (dealtDamage && source !== 'collateral' && struckSide !== undefined) {
    noteOffence(world, ctx, attacker, struckSide);
  }
  // A damaging blow on a human marks its owner as attacked by the striker's owner, shield or no shield:
  // the original marks it on the computed damage, before the pool is touched.
  if (
    dealtDamage &&
    source !== 'collateral' &&
    (world.has(target, Person) || world.has(target, AnimalForm))
  ) {
    recordPlayerAttack(world, ownerOf(world, target), ownerOf(world, attacker));
  }
  // Fight experience is earned by blow time, and only from a blow that took hitpoints: a script-shielded
  // target trains neither its striker nor itself, or an army could train to full on an indestructible house.
  // A shot grants its striker's once for all it strikes (`projectileSystem`).
  const survives = world.get(target, Health).hitpoints > 0;
  if (dealt > 0) {
    const blowTicks = source === 'melee' ? meleeClipTicks(world, ctx, attacker) : (blow.blowTicks ?? 0);
    const share = blow.blowShare ?? WHOLE_CLIP;
    if (source === 'melee') {
      const struck = isStructureTarget(world, target) ? 'structure' : 'living';
      grantFightExperience(world, ctx, attacker, weaponMainType, 'melee', blowTicks, struck, share);
    }
    if (survives && (world.has(target, Person) || world.has(target, AnimalForm))) {
      grantBlowTakenExperience(world, ctx, target, blowTicks, share);
    }
  }
  if (!survives) {
    spawnCarcasses(world, ctx, attacker, target);
    // The side that struck is credited as the cleanup reaps the target; a hunted animal counts nowhere.
    if (!isWildlife(world, target) || world.has(target, AnimalForm))
      world.add(target, FatalBlow, { player: side ?? UNOWNED_KEY });
    // Only humans are counted: a razed house belongs to no kill tally a goal reads.
    if (world.has(target, Person) || world.has(target, AnimalForm)) recordHumanKill(world, side);
  } else {
    // All reactions are applied after the caller's loop.
    if (dealt > 0) {
      const frostPct =
        source === 'melee'
          ? frostOnHitPctOf(world, ctx.content, attacker)
          : blow.vehicleShot === true
            ? 0
            : (blow.frostOnHitPct ?? 0);
      const frostPoints = frostFromDamage(dealt, pool.max, frostPct);
      if (frostPoints > 0) pendingReactions.push({ kind: 'chill', victim: target, points: frostPoints });
    }
    if (landed.critical) {
      collectCriticalSwingBreak(world, ctx, target, wound.damage, pool.max, pendingReactions);
    }
    collectHitReaction(world, ctx, target, pendingReactions);
  }
  if (blocked !== undefined) return { blocked };
  return dealtDamage ? wound : null;
}

/** The length in ticks of a melee striker's attack clip, man or beast; 0 for a striker with no identity. */
function meleeClipTicks(world: World, ctx: SystemContext, attacker: Entity): number {
  const identity = trySettlerIdentity(world, ctx.content, attacker);
  return identity === undefined ? 0 : attackClipTiming(ctx.content, identity).length;
}

/** Whether this target is unharmable - an invulnerable human, a house's indestructible bit or an animal's
 *  no-damage flag. */
function shielded(world: World, ctx: SystemContext, target: Entity): boolean {
  return (
    isInvulnerableHuman(world, ctx.content, target) ||
    hasHouseBehaviour(world, target, HOUSE_BEHAVIOUR.INDESTRUCTIBLE) ||
    hasAnimalFlag(world, target, ANIMAL_FLAG.TAKES_NO_DAMAGE)
  );
}
