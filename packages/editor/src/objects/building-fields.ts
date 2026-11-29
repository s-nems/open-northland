import { PLACED_CONDITION_FULL_PCT } from '@open-northland/data';
import type { ScriptDocument, UnitId } from '@open-northland/data/map-format';
import type { SharedField } from './person-fields.js';

type Building = Extract<ScriptDocument['units'][number], { readonly kind: 'building' }>;

/** The condition in percent a building starts with: its own, or full. */
export function buildingCondition(building: Building): number {
  return building.conditionPct ?? PLACED_CONDITION_FULL_PCT;
}

/** The condition every one of `buildings` starts with, or that they differ; null for none. */
export function sharedBuildingCondition(buildings: readonly Building[]): SharedField<number> | null {
  const held = new Set(buildings.map(buildingCondition));
  if (held.size > 1) return { kind: 'mixed' };
  const [value] = held;
  return value === undefined ? null : { kind: 'same', value };
}

/**
 * `script` with each building of `ids` starting at condition `pct`, full left out as the format keeps
 * it; the very script where none changes. An id of no building is passed over. Its cost is a pass over
 * the units.
 */
export function setBuildingCondition(
  script: ScriptDocument,
  ids: ReadonlySet<UnitId>,
  pct: number,
): ScriptDocument {
  let changed = false;
  const units = script.units.map((unit) => {
    if (unit.kind !== 'building' || !ids.has(unit.id) || buildingCondition(unit) === pct) return unit;
    changed = true;
    const { conditionPct, ...rest } = unit;
    return pct >= PLACED_CONDITION_FULL_PCT ? rest : { ...rest, conditionPct: pct };
  });
  return changed ? { ...script, units } : script;
}
