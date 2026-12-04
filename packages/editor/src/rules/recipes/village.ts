import type { Seat, SubMapId } from '@open-northland/data';
import type { ActionLine } from '@open-northland/map-format';
import type { MapContent } from '../../model/index.js';
import { type Outcome, oneRule } from './outcome.js';
import { type Trigger, triggerLines } from './trigger.js';
import {
  type FolderChoice,
  type GroupChoice,
  type PlaceChoice,
  type RecipeEdit,
  type RecipeWriter,
  writeRecipe,
} from './writer.js';

/** What a player takes over: everything a seat has, everything it has in an area, a people group,
 *  or a vehicle group, whose crews stay with their owner. */
export type Taken =
  | { readonly kind: 'all'; readonly village: Seat }
  | { readonly kind: 'area'; readonly village: Seat; readonly area: PlaceChoice<'area'> }
  | { readonly kind: 'people'; readonly group: GroupChoice }
  | { readonly kind: 'vehicles'; readonly group: GroupChoice };

/** What „Wioska się przyłącza” and „Postać dołącza” ask. */
export interface Takeover {
  readonly taken: Taken;
  /** The seat that takes it over. */
  readonly player: Seat;
  readonly trigger: Trigger;
  /** The next objective and the page after the take-over. */
  readonly after: Omit<Outcome, 'reveal'>;
}

/** The names the recipe writes in the author's language: its folder's, its rule's and a new page's. */
interface TakeoverNames {
  readonly folder: FolderChoice;
  readonly rule: string;
  readonly page: string;
}

/** The line that hands `taken` to `player`; null once the group or area is gone or the map ran out of
 *  room for it. */
function takenLine(writer: RecipeWriter, player: Seat, taken: Taken): ActionLine | null {
  switch (taken.kind) {
    case 'all':
      return { kind: 'transferEverything', from: taken.village, to: player };
    case 'area': {
      const area = writer.place(taken.area);
      return area === null
        ? null
        : { kind: 'transferEverythingInArea', from: taken.village, to: player, area };
    }
    case 'people': {
      const people = writer.group(taken.group, 'people');
      return people === null ? null : { kind: 'transferGroup', group: people, to: player };
    }
    case 'vehicles': {
      const vehicles = writer.group(taken.group, 'vehicles');
      return vehicles === null ? null : { kind: 'transferGroup', group: vehicles, to: player };
    }
  }
}

/** One rule, on at start: once the trigger holds, the player takes over what is taken, then the next
 *  objective is switched on and the page shows. */
export function takeOver(
  map: MapContent,
  subMap: SubMapId | null,
  values: Takeover,
  names: TakeoverNames,
): RecipeEdit {
  const { taken, player } = values;
  if ((taken.kind === 'all' || taken.kind === 'area') && taken.village === player)
    throw new RangeError(`rules: a village joins another seat, not ${player} itself`);
  return writeRecipe(map, subMap, names.folder, (writer) => {
    const conditions = triggerLines(writer, values.trigger);
    const line = takenLine(writer, player, taken);
    return oneRule(writer, names, conditions, line === null ? null : [line], {
      ...values.after,
      reveal: null,
    });
  });
}
