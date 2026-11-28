import { EQUIP_MISC_PLACES } from '@open-northland/data';
import type {
  PersonEquipment,
  PersonEquipmentSlot,
  ScriptDocument,
  UnitId,
} from '@open-northland/data/map-format';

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

/**
 * `script` with person `id` holding `good` at `place`, or nothing there for null; the very script where
 * that changes nothing or `id` names no person. Carried goods close up, so the list holds no gap and a
 * good put past its end takes the first free place; one past the last place changes nothing.
 */
export function setEquipment(
  script: ScriptDocument,
  id: UnitId,
  place: EquipmentPlace,
  good: string | null,
): ScriptDocument {
  const at = script.units.findIndex((unit) => unit.id === id);
  const unit = script.units[at];
  if (unit?.kind !== 'person' || heldAt(unit.equipment, place) === good) return script;
  const held = heldOf(unit.equipment);
  let next: Held;
  if (typeof place === 'number') {
    const misc = [...held.misc];
    if (good === null) misc.splice(place, 1);
    else if (place < misc.length) misc[place] = good;
    else if (misc.length < EQUIP_MISC_PLACES) misc.push(good);
    else return script;
    next = { ...held, misc };
  } else next = { ...held, [place]: good ?? undefined };
  const equipment = equipmentOf(next);
  const { equipment: _replaced, ...rest } = unit;
  const person = equipment === undefined ? rest : { ...rest, equipment };
  return { ...script, units: script.units.map((each, index) => (index === at ? person : each)) };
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
