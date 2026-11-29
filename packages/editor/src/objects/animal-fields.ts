import type { ScriptDocument, UnitId } from '@open-northland/data/map-format';
import type { SharedField } from './person-fields.js';

type Animal = Extract<ScriptDocument['units'][number], { readonly kind: 'animal' }>;

/** Whether every one of `animals` carries flag `flag` of its behaviour word. */
export function sharedAnimalFlag(animals: readonly Animal[], flag: number): SharedField<boolean> {
  const values = new Set(animals.map((animal) => ((animal.behaviour ?? 0) & flag) !== 0));
  if (values.size > 1) return { kind: 'mixed' };
  const [value = false] = values;
  return { kind: 'same', value };
}

/** `script` with flag `flag` set or cleared on every animal of `ids`, the word left out once it holds no
 *  flag; the very script where no animal changes. Its cost is a pass over the units. */
export function setAnimalFlag(
  script: ScriptDocument,
  ids: ReadonlySet<UnitId>,
  flag: number,
  on: boolean,
): ScriptDocument {
  let changed = false;
  const units = script.units.map((unit) => {
    if (unit.kind !== 'animal' || !ids.has(unit.id)) return unit;
    const held = unit.behaviour ?? 0;
    const mask = (on ? held | flag : held & ~flag) >>> 0;
    if (mask === held) return unit;
    changed = true;
    const { behaviour: _, ...rest } = unit;
    return mask === 0 ? rest : { ...rest, behaviour: mask };
  });
  return changed ? { ...script, units } : script;
}
