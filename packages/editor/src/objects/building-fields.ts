import { PLACED_CONDITION_FULL_PCT } from '@open-northland/data';
import type { ScriptDocument, UnitId } from '@open-northland/map-format';
import type { SharedField } from './person-fields.js';

type Building = Extract<ScriptDocument['units'][number], { readonly kind: 'building' }>;

/** The condition in percent a building starts with: its own, or full. */
function buildingCondition(building: Building): number {
  return building.conditionPct ?? PLACED_CONDITION_FULL_PCT;
}

/** What every one of `buildings` holds by `read`, or that they differ; null for none. */
function sharedOf<Value>(
  buildings: readonly Building[],
  read: (building: Building) => Value,
): SharedField<Value> | null {
  const [first] = buildings;
  if (first === undefined) return null;
  return new Set(buildings.map(read)).size > 1 ? { kind: 'mixed' } : { kind: 'same', value: read(first) };
}

/** The condition every one of `buildings` starts with, or that they differ; null for none. */
export function sharedBuildingCondition(buildings: readonly Building[]): SharedField<number> | null {
  return sharedOf(buildings, buildingCondition);
}

/** The own pool every one of `buildings` holds, undefined for its type's, or that they differ; null for
 *  none. */
export function sharedBuildingHitpoints(
  buildings: readonly Building[],
): SharedField<number | undefined> | null {
  return sharedOf(buildings, (building) => building.hitpoints);
}

/** `script` with each building of `ids` passed through `edit`; the very script where none changes. An id
 *  of no building is passed over. Its cost is a pass over the units. */
function editBuildings(
  script: ScriptDocument,
  ids: ReadonlySet<UnitId>,
  edit: (building: Building) => Building,
): ScriptDocument {
  let changed = false;
  const units = script.units.map((unit) => {
    if (unit.kind !== 'building' || !ids.has(unit.id)) return unit;
    const next = edit(unit);
    if (next !== unit) changed = true;
    return next;
  });
  return changed ? { ...script, units } : script;
}

/** `script` with each building of `ids` starting at condition `pct`, full left out as the format keeps
 *  it; the very script where none changes. */
export function setBuildingCondition(
  script: ScriptDocument,
  ids: ReadonlySet<UnitId>,
  pct: number,
): ScriptDocument {
  return editBuildings(script, ids, (unit) => {
    if (buildingCondition(unit) === pct) return unit;
    const { conditionPct, ...rest } = unit;
    return pct >= PLACED_CONDITION_FULL_PCT ? rest : { ...rest, conditionPct: pct };
  });
}

/** `script` with each building of `ids` holding a pool of `hitpoints` of its own, its type's for
 *  undefined; the very script where none changes. */
export function setBuildingHitpoints(
  script: ScriptDocument,
  ids: ReadonlySet<UnitId>,
  hitpoints: number | undefined,
): ScriptDocument {
  return editBuildings(script, ids, (unit) => {
    if (unit.hitpoints === hitpoints) return unit;
    const { hitpoints: _, ...rest } = unit;
    return hitpoints === undefined ? rest : { ...rest, hitpoints };
  });
}

/** Whether every one of `buildings` is held to its tier, or that they differ; null for none. */
export function sharedBuildingNoUpgrade(buildings: readonly Building[]): SharedField<boolean> | null {
  return sharedOf(buildings, (building) => building.noUpgrade === true);
}

/** `script` with each building of `ids` held to its tier, or let rise with `held` false, which the format
 *  leaves out; the very script where none changes. */
export function setBuildingNoUpgrade(
  script: ScriptDocument,
  ids: ReadonlySet<UnitId>,
  held: boolean,
): ScriptDocument {
  return editBuildings(script, ids, (unit) => {
    if ((unit.noUpgrade === true) === held) return unit;
    const { noUpgrade: _, ...rest } = unit;
    return held ? { ...rest, noUpgrade: true } : rest;
  });
}
