import type { Seat } from '@open-northland/data';
import {
  ANIMAL_TRAITS,
  type AnimalTrait,
  type ScriptDocument,
  type UnitId,
  withMaskName,
} from '@open-northland/data/map-format';
import type { SharedField } from './person-fields.js';

type Animal = Extract<ScriptDocument['units'][number], { readonly kind: 'animal' }>;

/** Whether every one of `animals` has trait `trait`. */
export function sharedAnimalTrait(animals: readonly Animal[], trait: AnimalTrait): SharedField<boolean> {
  const values = new Set(animals.map((animal) => animal.behavior?.includes(trait) === true));
  if (values.size > 1) return { kind: 'mixed' };
  const [value = false] = values;
  return { kind: 'same', value };
}

/** `script` with trait `trait` given to or taken from every animal of `ids`, the behavior left out
 *  once it holds no trait; the very script where no animal changes. Its cost is a pass over the units. */
export function setAnimalTrait(
  script: ScriptDocument,
  ids: ReadonlySet<UnitId>,
  trait: AnimalTrait,
  on: boolean,
): ScriptDocument {
  let changed = false;
  const units = script.units.map((unit) => {
    if (unit.kind !== 'animal' || !ids.has(unit.id)) return unit;
    const held = unit.behavior ?? [];
    if (held.includes(trait) === on) return unit;
    changed = true;
    const traits = withMaskName(ANIMAL_TRAITS, held, trait, on);
    const { behavior: _, ...rest } = unit;
    return traits.length === 0 ? rest : { ...rest, behavior: traits };
  });
  return changed ? { ...script, units } : script;
}

/** The owner every one of `animals` has: a player, or 'wild'. */
export function sharedAnimalOwner(animals: readonly Animal[]): SharedField<Seat | 'wild'> {
  const values = new Set(animals.map((animal) => animal.seat));
  if (values.size > 1) return { kind: 'mixed' };
  const [value = 'wild'] = values;
  return { kind: 'same', value };
}

/** `script` with every animal of `ids` given to `seat`, or set wild with 'wild'; the very script where no
 *  animal changes. Its cost is a pass over the units. */
export function setAnimalOwner(
  script: ScriptDocument,
  ids: ReadonlySet<UnitId>,
  seat: Seat | 'wild',
): ScriptDocument {
  let changed = false;
  const units = script.units.map((unit) => {
    if (unit.kind !== 'animal' || !ids.has(unit.id) || unit.seat === seat) return unit;
    changed = true;
    return { ...unit, seat };
  });
  return changed ? { ...script, units } : script;
}
