import {
  PLACED_HITPOINTS_MAX,
  PLACED_HITPOINTS_MIN,
  PLACED_SCALE_MAX_PCT,
  PLACED_SCALE_MIN_PCT,
} from '@open-northland/data';
import {
  Health,
  ownerOf,
  ScriptedLook,
  Settler,
  setFrostBlows,
  setVisualScale,
} from '../../../components/index.js';
import type { Entity, World } from '../../../ecs/world.js';
import { ruledUnitPool } from '../../match/strength-rules.js';
import { stageOf } from '../../readviews/index.js';
import type { MissionPass } from '../pass.js';
import { missionHumansInOwnBody } from '../targets.js';

/**
 * Our line, not the original's: every living grown member of group `humanId` takes a life pool of
 * `hitpoints` of his own, filled, as a person a map places with them starts; he heals up to it from
 * then on. A baby or a child keeps the pool of his stage, as at placing. A number read from the map
 * past the bounds of a placed person's pool counts as the nearest bound.
 */
export function setScriptedHumansHitpoints(pass: MissionPass, humanId: number, hitpoints: number): void {
  const { world } = pass;
  const own = within(hitpoints, PLACED_HITPOINTS_MIN, PLACED_HITPOINTS_MAX);
  for (const e of bodiesOf(world, humanId)) {
    const pool = ruledUnitPool(world, ownerOf(world, e), own);
    const health = world.get(e, Health);
    if (health.hitpoints === pool && health.max === pool) continue;
    const written = world.mut(e, Health);
    written.hitpoints = pool;
    written.max = pool;
  }
}

/**
 * Our line, not the original's: every living grown member of group `humanId` draws at `scalePct`
 * percent of his look's size from now on; full size gives him his look's own. A baby or a child keeps
 * the size of his stage, as at placing. A number read from the map past the sizes a placed person
 * takes counts as the nearest one.
 */
export function setScriptedHumansScale(pass: MissionPass, humanId: number, scalePct: number): void {
  const { world } = pass;
  const pct = within(scalePct, PLACED_SCALE_MIN_PCT, PLACED_SCALE_MAX_PCT);
  for (const e of bodiesOf(world, humanId)) setVisualScale(world, e, pct);
}

/** Our line, not the original's: the blows and shots of every living member of group `humanId` chill
 *  what they hit from now on, or no longer do. */
export function setScriptedHumansFrostBlows(pass: MissionPass, humanId: number, active: boolean): void {
  const { world } = pass;
  for (const e of missionHumansInOwnBody(world, humanId)) {
    if ((world.tryGet(e, Health)?.hitpoints ?? 0) > 0) setFrostBlows(world, e, active);
  }
}

/**
 * Our line, not the original's: every living member of group `humanId` wears the recipes `palettes` from
 * now on, as a person the map places in a group with them; none gives him his own look back. People the
 * group gains later wear the group's own look, not this one.
 */
export function dressScriptedHumans(pass: MissionPass, humanId: number, palettes: readonly string[]): void {
  const { world } = pass;
  for (const e of missionHumansInOwnBody(world, humanId)) {
    if ((world.tryGet(e, Health)?.hitpoints ?? 0) > 0) dress(world, e, palettes);
  }
}

/** `e` dressed in `recipes`, or in his own look with none; a person already so is left untouched. */
function dress(world: World, e: Entity, recipes: readonly string[]): void {
  const worn = world.tryGet(e, ScriptedLook)?.recipes ?? [];
  if (worn.length === recipes.length && worn.every((recipe, at) => recipe === recipes[at])) return;
  if (recipes.length === 0) world.remove(e, ScriptedLook);
  else world.add(e, ScriptedLook, { recipes: [...recipes] });
}

const within = (value: number, min: number, max: number): number => Math.min(Math.max(value, min), max);

/** The members of group `humanId` a line may give a body of their own: living, and grown. */
function bodiesOf(world: World, humanId: number): Entity[] {
  return missionHumansInOwnBody(world, humanId).filter((e) => {
    if ((world.tryGet(e, Health)?.hitpoints ?? 0) <= 0) return false;
    return world.has(e, Settler) && stageOf(world, e) === undefined;
  });
}
