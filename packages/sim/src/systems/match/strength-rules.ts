import {
  buildingHitpointsPct,
  Health,
  ownerOf,
  Settler,
  STANDARD_RULE_PCT,
  setAiRulesCover,
  unitDamagePct,
  unitHitpointsPct,
  Vehicle,
} from '../../components/index.js';
import type { Entity, World } from '../../ecs/world.js';
import { ownedUnits } from '../ai-shared/seat-roster.js';
import { resizeUnitHealth } from '../lifecycle/unit-health.js';
import { vehicleIndex } from '../vehicles/registry.js';

// The host's damage and hitpoint match rules (`CustomRules`) applied to blows and pools. They are our
// own additions, not the original's. A unit is a person, an animal or a vehicle, sized by its owner's
// rule; a building, a wall or a gate takes the building rule.

/** `value` at `pct` percent, rounded down; a positive value never drops below 1. */
export function scaledByRulePct(value: number, pct: number): number {
  if (pct === STANDARD_RULE_PCT || value <= 0) return value;
  return Math.max(1, Math.trunc((value * pct) / STANDARD_RULE_PCT));
}

/** The hitpoints a landed blow of `damage` takes under the damage rule of the striker's side `owner`. */
export function ruledBlowDamage(world: World, owner: number | undefined, damage: number): number {
  return scaledByRulePct(damage, unitDamagePct(world, owner));
}

/** A building's, wall's or gate's maximum pool from its `stock` hitpoints. */
export function ruledBuildingPool(world: World, stock: number): number;
export function ruledBuildingPool(world: World, stock: number | undefined): number | undefined;
export function ruledBuildingPool(world: World, stock: number | undefined): number | undefined {
  return stock === undefined ? undefined : scaledByRulePct(stock, buildingHitpointsPct(world));
}

/** A unit's maximum pool from its `stock` hitpoints, for a unit of `owner`. */
export function ruledUnitPool(world: World, owner: number | undefined, stock: number): number {
  return scaledByRulePct(stock, unitHitpointsPct(world, owner));
}

/**
 * Resize unit `e`'s pool after its owner changed from `previous`, keeping its health fraction. The new
 * maximum is the old one taken from the previous owner's rule to the current owner's, rounded down.
 * Anything but a unit is left alone.
 */
export function resizeUnitPoolForOwner(world: World, e: Entity, previous: number | undefined): void {
  if (!world.has(e, Settler) && !world.has(e, Vehicle)) return;
  resizeUnitPool(world, e, unitHitpointsPct(world, previous), unitHitpointsPct(world, ownerOf(world, e)));
}

/**
 * Keep the AI rules on `player`'s units to who controls the seat: as it passes between a person and the
 * computer (`computer`), its units take the new side's damage, and every unit it owns is resized to the
 * new side's hitpoint rule, keeping its health fraction. A world on the standard rules writes nothing.
 */
export function followSeatControl(world: World, player: number, computer: boolean): void {
  const from = unitHitpointsPct(world, player);
  if (!setAiRulesCover(world, player, computer)) return;
  const to = unitHitpointsPct(world, player);
  if (from === to) return;
  for (const e of ownedUnits(world, player)) resizeUnitPool(world, e, from, to);
  for (const e of vehicleIndex(world).ownedBy(player)) resizeUnitPool(world, e, from, to);
}

/** Resize `e`'s pool from the hitpoint rule `from` to `to`, in percent, keeping its health fraction. */
function resizeUnitPool(world: World, e: Entity, from: number, to: number): void {
  const health = world.tryGet(e, Health);
  if (health === undefined || from === to) return;
  resizeUnitHealth(world, e, health.max, Math.max(1, Math.trunc((health.max * to) / from)));
}
