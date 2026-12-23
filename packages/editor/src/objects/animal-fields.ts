import type { Seat } from '@open-northland/data';
import {
  ANIMAL_TRAITS,
  type AnimalTrait,
  type ScriptDocument,
  type UnitId,
  withMaskName,
} from '@open-northland/map-format';
import type { SharedField } from './person-fields.js';

type Animal = Extract<ScriptDocument['units'][number], { readonly kind: 'animal' }>;

/** A behaviour the format holds as a field of the animal, not as a trait of its `behavior`. */
export const ANIMAL_FLAGS = ['holdsPlace'] as const;
export type AnimalFlag = (typeof ANIMAL_FLAGS)[number];
/** A behaviour „Zachowanie” switches on an animal: a trait, or a flag of its own. */
export type AnimalSwitch = AnimalTrait | AnimalFlag;

const isAnimalFlag = (name: AnimalSwitch): name is AnimalFlag =>
  (ANIMAL_FLAGS as readonly string[]).includes(name);

const holds = (animal: Animal, name: AnimalSwitch): boolean =>
  isAnimalFlag(name) ? animal[name] === true : animal.behavior?.includes(name) === true;

/** Whether every one of `animals` has behaviour `name`. */
export function sharedAnimalTrait(animals: readonly Animal[], name: AnimalSwitch): SharedField<boolean> {
  const values = new Set(animals.map((animal) => holds(animal, name)));
  if (values.size > 1) return { kind: 'mixed' };
  const [value = false] = values;
  return { kind: 'same', value };
}

/** `script` with behaviour `name` given to or taken from every animal of `ids`: a flag left out when off,
 *  the behavior left out once it holds no trait; the very script where no animal changes. Its cost is a
 *  pass over the units. */
export function setAnimalTrait(
  script: ScriptDocument,
  ids: ReadonlySet<UnitId>,
  name: AnimalSwitch,
  on: boolean,
): ScriptDocument {
  let changed = false;
  const units = script.units.map((unit) => {
    if (unit.kind !== 'animal' || !ids.has(unit.id) || holds(unit, name) === on) return unit;
    changed = true;
    if (isAnimalFlag(name)) {
      const { [name]: _, ...rest } = unit;
      return on ? { ...rest, [name]: true as const } : rest;
    }
    const traits = withMaskName(ANIMAL_TRAITS, unit.behavior ?? [], name, on);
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

/** `script` with every animal of `ids` given to `seat`, or set wild with 'wild'; an animal given to a seat
 *  stops holding its place, which only a wild one does. The very script where no animal changes. Its cost
 *  is a pass over the units. */
export function setAnimalOwner(
  script: ScriptDocument,
  ids: ReadonlySet<UnitId>,
  seat: Seat | 'wild',
): ScriptDocument {
  let changed = false;
  const units = script.units.map((unit) => {
    if (unit.kind !== 'animal' || !ids.has(unit.id) || unit.seat === seat) return unit;
    changed = true;
    if (seat === 'wild') return { ...unit, seat };
    const { holdsPlace: _, ...tame } = unit;
    return { ...tame, seat };
  });
  return changed ? { ...script, units } : script;
}
