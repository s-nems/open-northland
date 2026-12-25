import type { CustomItem, EquipCategory } from '@open-northland/data';
import type { MapContentNames } from './names.js';

/**
 * `names` with every custom item of a map added to the content names a script is validated
 * against. A custom item takes its base item's equipment slot and start-equipment holders, and a
 * weapon adds its soldier classes under the new weapon's name; the compiled content narrows those
 * by the item's own values, while the format only needs names that exist so a map naming its own
 * item reads.
 */
export function withCustomItemNames(
  names: MapContentNames,
  items: readonly CustomItem[] | undefined,
): MapContentNames {
  if (items === undefined || items.length === 0) return names;
  const customIds = new Set(items.map((item) => item.id));
  const goods = [...names.goods];
  const known = new Set(goods);
  const equipment =
    names.equipment === null
      ? null
      : {
          goods: [...names.equipment.goods],
          holders: names.equipment.holders.map((holder) => ({ ...holder, goods: [...holder.goods] })),
        };
  const classes = [...names.people.classes];
  const slots = new Map<string, EquipCategory>();
  for (const row of names.equipment?.goods ?? []) slots.set(row.good, row.slot);
  const addName = (id: string): void => {
    if (known.has(id)) return;
    known.add(id);
    goods.push(id);
  };
  const baseOf = (base: string): EquipCategory | null => {
    if (customIds.has(base)) return null;
    const slot = slots.get(base);
    return slot ?? null;
  };
  for (const item of items) {
    addName(item.id);
    const baseSlot = baseOf(item.base);
    if (equipment !== null && baseSlot !== null && baseSlot === item.slot) {
      equipment.goods.push({ good: item.id, slot: item.slot });
      for (const holder of equipment.holders) {
        if (holder.goods.includes(item.base) && !holder.goods.includes(item.id)) {
          holder.goods.push(item.id);
        }
      }
    }
    if (item.slot === 'weapon') {
      for (const row of names.people.classes) {
        if (row.weapon !== item.base) continue;
        if (
          classes.some((each) => each.tribe === row.tribe && each.weapon === item.id && each.job === row.job)
        )
          continue;
        classes.push({ ...row, weapon: item.id });
      }
    }
  }
  return {
    ...names,
    goods,
    people: { ...names.people, classes },
    equipment:
      equipment === null
        ? null
        : {
            goods: equipment.goods,
            holders: equipment.holders.filter((holder) => holder.goods.length > 0),
          },
  };
}
