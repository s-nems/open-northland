import type { Seat, SubMapId } from '@open-northland/data';
import type { AreaId } from '@open-northland/data/map-format';
import type { MapContent } from '../../model/index.js';
import { type Reacher, triggerLines } from './trigger.js';
import { type PlaceChoice, type RecipeEdit, refusedRecipe, writeRecipe } from './writer.js';

/** What „Wejście do mapy podrzędnej” asks. */
interface SubMapTrip {
  /** Who enters, and the area of the shown map they enter by. */
  readonly who: Reacher;
  readonly entrance: PlaceChoice<'area'>;
  readonly subMap: SubMapId;
  /** The seat whose people leave the sub-map, and the area of the sub-map they leave by. */
  readonly player: Seat;
  readonly exit: AreaId;
}

/** The names the recipe writes in the author's language: its folders' and the two rules'. */
interface SubMapTripNames {
  readonly folder: string;
  readonly enter: string;
  readonly leave: string;
}

/**
 * „Wejście do mapy podrzędnej”: a rule of the shown map, on at start, starts the sub-map once someone
 * reaches the entrance, and a rule of the sub-map, on at its start, returns to the map that started it
 * once someone of the seat reaches the exit, the corpus's 77 rules of `travelToMap`, each with its
 * `returnToMainMap` in the sub-map. Each rule goes into a new folder of its own map, both in one step. The
 * entrance rule fires once: the map it returns to stands as it was left, the people still at the
 * entrance.
 */
export function subMapTrip(
  map: MapContent,
  subMap: SubMapId | null,
  values: SubMapTrip,
  names: SubMapTripNames,
): RecipeEdit {
  if (values.subMap === subMap) throw new RangeError(`rules: sub-map ${subMap} cannot start itself`);
  const here = writeRecipe(map, subMap, names.folder, (writer) => {
    const conditions = triggerLines(writer, { kind: 'reached', who: values.who, area: values.entrance });
    const target = writer.heldSubMap(values.subMap);
    const [id] = writer.ruleIds(1) ?? [];
    if (conditions === null || target === null || id === undefined) return [];
    return [
      { id, label: names.enter, active: true, conditions, actions: [{ kind: 'travelToMap', map: target }] },
    ];
  });
  if (here.refused !== null) return here;
  const there = writeRecipe(map, values.subMap, names.folder, (writer) => {
    const exit = writer.place<'area'>({ held: values.exit });
    const [id] = writer.ruleIds(1) ?? [];
    if (exit === null || id === undefined) return [];
    return [
      {
        id,
        label: names.leave,
        active: true,
        conditions: [{ kind: 'seatInArea', seat: values.player, area: exit }],
        actions: [{ kind: 'returnToMainMap' }],
      },
    ];
  });
  if (there.refused !== null) return refusedRecipe(map, subMap, names.folder, there.refused);
  return { ...here, edit: { ...here.edit, swaps: [...here.edit.swaps, ...there.edit.swaps] } };
}
