import { GROUND_WATER } from '@open-northland/data';
import {
  type GroundTable,
  MAX_FISH_PER_SWARM,
  MAX_FISH_SWARMS,
  type SubMapId,
} from '@open-northland/data/map-format';
import type { Change, History } from '../history/index.js';
import { type EditorTerrain, type EditStep, type FishShoal, type MapModel, scopeOf } from '../model/index.js';
import { groundKindAt, onLattice } from './nodes.js';

/** „Ilość” of a shoal: the format's 1 to 30 fish, 10 unless the author picks another
 *  (an editor design value). */
export const SHOAL_FISH = { least: 1, most: MAX_FISH_PER_SWARM, initial: 10 } as const;

/**
 * Why a shoal is not placed: its node lies off the map, the map holds the 500 shoals the format takes, it
 * holds a number of fish a shoal does not, its node is no water, or another shoal stands there.
 */
export type ShoalRefusal = 'outsideMap' | 'shoalsFull' | 'count' | 'waterOnly' | 'taken';

/** Why `shoal` would not be placed on `terrain`, or null where it is; with `over`, in place of a shoal
 *  standing on its node. `grounds` reads the kind of the terrain's ground patterns. Its cost is the node's
 *  surroundings and the list of shoals. */
export function shoalRefusal(
  terrain: EditorTerrain,
  grounds: GroundTable,
  shoal: FishShoal,
  over = false,
): ShoalRefusal | null {
  const { hx, hy, count } = shoal;
  if (!onLattice(terrain, hx, hy)) return 'outsideMap';
  const held = terrain.fish.some((other) => other.hx === hx && other.hy === hy);
  if (terrain.fish.length >= MAX_FISH_SWARMS && !(over && held)) return 'shoalsFull';
  if (!Number.isInteger(count) || count < SHOAL_FISH.least || count > SHOAL_FISH.most) return 'count';
  if (groundKindAt(terrain, grounds, hx, hy) !== GROUND_WATER) return 'waterOnly';
  return held && !over ? 'taken' : null;
}

/**
 * Place `shoal` on the main map or sub-map `subMap` as one undo step named by `step`, or say why it is
 * not placed ({@link shoalRefusal}); with `over`, taking off the shoal standing on its node in the same
 * step. The step's change is recorded in `history`.
 */
export function placeShoal(
  model: MapModel,
  history: History,
  subMap: SubMapId | null,
  grounds: GroundTable,
  shoal: FishShoal,
  step: EditStep,
  over = false,
): ShoalRefusal | null {
  const { terrain } = scopeOf(model, subMap);
  const refusal = shoalRefusal(terrain, grounds, shoal, over);
  if (refusal !== null) return refusal;
  const held = terrain.fish.findIndex((other) => other.hx === shoal.hx && other.hy === shoal.hy);
  const edit = model.editTerrain(subMap);
  let change: Change | null = null;
  try {
    if (held >= 0) edit.removeFish(held);
    edit.addFish(shoal);
  } finally {
    change = edit.finish(step);
  }
  if (change !== null) history.record(change);
  return null;
}
