import type { PersonEquipment, PersonEquipmentSlot } from '@open-northland/data';
import { EQUIP_MISC_PLACES } from '@open-northland/data';
import type { ScriptDocument, UnitId } from '@open-northland/data/map-format';

/** Whether a person of trade `job` may hold `good`, in the slot the good fills, from the start. */
export type EquipmentHolds = (job: string, good: string) => boolean;

/** Where a placed person holds a good: a slot, or a carried place counted from 0. */
export type EquipmentPlace = PersonEquipmentSlot | number;

/** The good `equipment` holds at `place`, or null. */
export function heldAt(equipment: PersonEquipment | undefined, place: EquipmentPlace): string | null {
  if (typeof place === 'number') return equipment?.misc?.[place] ?? null;
  return equipment?.[place] ?? null;
}

/** A person's goods by field, every carried good listed. */
interface Held {
  readonly armor?: string | undefined;
  readonly boots?: string | undefined;
  readonly tool?: string | undefined;
  readonly misc: readonly string[];
}

const heldOf = (equipment: PersonEquipment | undefined): Held => ({
  ...equipment,
  misc: equipment?.misc ?? [],
});

/** What several people hold at one place: the same good, or none, for every one of them, or goods that
 *  differ between them. */
export type SharedGood = { readonly kind: 'same'; readonly good: string | null } | { readonly kind: 'mixed' };

/** What every equipment of `held` holds at `place`; the same nothing for no equipment at all. */
export function sharedAt(held: readonly (PersonEquipment | undefined)[], place: EquipmentPlace): SharedGood {
  const goods = new Set(held.map((equipment) => heldAt(equipment, place)));
  if (goods.size > 1) return { kind: 'mixed' };
  const [good = null] = goods;
  return { kind: 'same', good };
}

/**
 * `equipment` holding `good` at `place`, or nothing there for null: undefined once it holds nothing, the
 * very equipment where that changes nothing. Carried goods close up, so the list holds no gap and a good
 * put past its end takes the first free place; one past the last place changes nothing.
 */
export function equipmentWith(
  equipment: PersonEquipment | undefined,
  place: EquipmentPlace,
  good: string | null,
): PersonEquipment | undefined {
  if (heldAt(equipment, place) === good) return equipment;
  const held = heldOf(equipment);
  if (typeof place !== 'number') return equipmentOf({ ...held, [place]: good ?? undefined });
  const misc = [...held.misc];
  if (good === null) misc.splice(place, 1);
  else if (place < misc.length) misc[place] = good;
  else if (misc.length < EQUIP_MISC_PLACES) misc.push(good);
  else return equipment;
  return equipmentOf({ ...held, misc });
}

/**
 * `script` with every person of `ids` holding `good` at `place`, or nothing there for null, as
 * {@link equipmentWith} gives it; the very script where that changes nothing. An id of no person is
 * passed over. Its cost is a pass over the units.
 */
export function setEquipment(
  script: ScriptDocument,
  ids: ReadonlySet<UnitId>,
  place: EquipmentPlace,
  good: string | null,
): ScriptDocument {
  let changed = false;
  const units = script.units.map((unit) => {
    if (unit.kind !== 'person' || !ids.has(unit.id)) return unit;
    const equipment = equipmentWith(unit.equipment, place, good);
    if (equipment === unit.equipment) return unit;
    changed = true;
    const { equipment: _replaced, ...rest } = unit;
    return equipment === undefined ? rest : { ...rest, equipment };
  });
  return changed ? { ...script, units } : script;
}

/** `equipment` with only the goods trade `job` may hold; undefined once none is left. */
export function equipmentOfJob(
  equipment: PersonEquipment | undefined,
  job: string,
  holds: EquipmentHolds,
): PersonEquipment | undefined {
  if (equipment === undefined) return undefined;
  const kept = (good: string | undefined) => (good !== undefined && holds(job, good) ? good : undefined);
  return equipmentOf({
    armor: kept(equipment.armor),
    boots: kept(equipment.boots),
    tool: kept(equipment.tool),
    misc: (equipment.misc ?? []).filter((good) => holds(job, good)),
  });
}

/** The format's equipment of `held`, each empty field left out; undefined when it holds nothing. */
function equipmentOf(held: Held): PersonEquipment | undefined {
  const equipment: PersonEquipment = {
    ...(held.armor === undefined ? {} : { armor: held.armor }),
    ...(held.boots === undefined ? {} : { boots: held.boots }),
    ...(held.tool === undefined ? {} : { tool: held.tool }),
    ...(held.misc.length === 0 ? {} : { misc: [...held.misc] }),
  };
  return Object.keys(equipment).length === 0 ? undefined : equipment;
}
