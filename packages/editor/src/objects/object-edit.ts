import { HALF_CELLS_PER_CELL } from '@open-northland/data';
import type { GroundTable, Seat } from '@open-northland/data/map-format';
import { type Change, commitDocumentEdit, type History } from '../history/index.js';
import { type EditStep, type MapModel, NO_OBJECT, NO_OWNER } from '../model/index.js';
import { SHOAL_FISH } from './fish.js';
import { fieldRefusal, groundRefusalAt, type LandscapeKind, type LandscapeRefusal } from './landscape.js';
import { isOwnedUnit, setOwner } from './owned.js';
import type { CopiedLandscape, ObjectSet } from './selection.js';

/** One terrain edit of the main map by `write`, recorded in `history` as the step `step` names. */
function editMainTerrain(
  model: MapModel,
  history: History,
  step: EditStep,
  write: (edit: ReturnType<MapModel['editTerrain']>) => void,
): void {
  const edit = model.editTerrain(null);
  let change: Change | null = null;
  try {
    write(edit);
  } finally {
    change = edit.finish(step);
  }
  if (change !== null) history.record(change);
}

/**
 * The landscape object on node `node` of the main map made `next`, another kind of it, level or owner,
 * as one undo step named by `step`; or why not: the node's ground takes no such kind, the kind has no
 * such level or no owner, or the dictionary has no room for it (`gone` where the node holds no object).
 * A kind the content lacks keeps its ground and its fields unchecked, as the map holds it.
 */
export function editLandscapeObject(
  model: MapModel,
  history: History,
  grounds: GroundTable,
  kinds: ReadonlyMap<string, LandscapeKind>,
  node: number,
  next: CopiedLandscape,
  step: EditStep,
): LandscapeRefusal | 'gone' | null {
  const { terrain } = model.main;
  if ((terrain.lanes.objectType[node] ?? NO_OBJECT) === NO_OBJECT) return 'gone';
  const kind = kinds.get(next.name);
  if (kind !== undefined) {
    const width = terrain.width * HALF_CELLS_PER_CELL;
    const refusal =
      groundRefusalAt(terrain, grounds, kind, node % width, Math.floor(node / width)) ??
      fieldRefusal(terrain, kind, next.level, next.owner);
    if (refusal !== null) return refusal;
  }
  editMainTerrain(model, history, step, (edit) => {
    edit.set('objectType', node, edit.nameIndex('objects', next.name));
    edit.set('objectLevel', node, next.level);
    edit.set('objectOwner', node, next.owner ?? NO_OWNER);
  });
  return null;
}

/** The shoals on node `(hx, hy)` of the main map given `count` fish each, as one undo step named by
 *  `step`, their places in the list kept; or why not: no shoal stands there, or a shoal holds no such
 *  count. */
export function setShoalFish(
  model: MapModel,
  history: History,
  hx: number,
  hy: number,
  count: number,
  step: EditStep,
): 'gone' | 'count' | null {
  const { terrain } = model.main;
  const at = terrain.fish.flatMap((shoal, index) => (shoal.hx === hx && shoal.hy === hy ? [index] : []));
  if (at.length === 0) return 'gone';
  if (!Number.isInteger(count) || count < SHOAL_FISH.least || count > SHOAL_FISH.most) return 'count';
  editMainTerrain(model, history, step, (edit) => {
    for (const index of at) edit.replaceFish(index, { hx, hy, count });
  });
  return null;
}

/** Whether every thing of `set` on the main map can have an owner: a building, person, vehicle or
 *  signpost, or a wall or gate of a kind `kinds` holds; false for an empty set. */
export function ownable(model: MapModel, set: ObjectSet, kinds: ReadonlyMap<string, LandscapeKind>): boolean {
  if (set.shoals.size > 0 || set.nodes.size + set.units.size === 0) return false;
  const { terrain, script } = model.main;
  const nameOf = (node: number) => terrain.names.objects[terrain.lanes.objectType[node] ?? NO_OBJECT];
  if (![...set.nodes].every((node) => kinds.get(nameOf(node) ?? '')?.ownable === true)) return false;
  return script.units.every((unit) => !set.units.has(unit.id) || isOwnedUnit(unit));
}

/**
 * Every thing of `set` on the main map given to `seat`, or to nobody with null, as one undo step named by
 * `step`: the walls and gates in one edit of the terrain, and the units with the crew ties the change
 * breaks left out (`setOwner`). A unit always has an owner, so null leaves the units as they are.
 */
export function setOwners(
  model: MapModel,
  history: History,
  set: ObjectSet,
  seat: Seat | null,
  step: EditStep,
): void {
  const { terrain } = model.main;
  const base = model.main.script;
  let script = base;
  if (seat !== null)
    for (const unit of base.units)
      if (set.units.has(unit.id) && isOwnedUnit(unit)) script = setOwner(script, unit.id, seat);
  const owner = seat ?? NO_OWNER;
  const walls = [...set.nodes].filter(
    (node) =>
      (terrain.lanes.objectType[node] ?? NO_OBJECT) !== NO_OBJECT &&
      terrain.lanes.objectOwner[node] !== owner,
  );
  if (walls.length === 0 && script === base) return;
  history.begin(step.name);
  try {
    if (walls.length > 0)
      editMainTerrain(model, history, step, (edit) => {
        for (const node of walls) edit.set('objectOwner', node, owner);
      });
    commitDocumentEdit(model, history, {
      stage: step.stage,
      subMap: null,
      step: step.name,
      swaps: [{ document: 'script', subMap: null, base, next: script, parts: ['units'] }],
    });
  } finally {
    history.end();
  }
}
