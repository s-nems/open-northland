import {
  CHEST_TYPES,
  MIN_OBJECT_LEVEL,
  type PeopleIndex,
  type Seat,
  type SubMapId,
} from '@open-northland/data';
import type { MapContent } from '../../model/index.js';
import { CHEST_WATCH_RANGE } from '../script/chests.js';
import { type Outcome, outcomeLines } from './outcome.js';
import { type Reward, rewardLines } from './rewards.js';
import { type FolderChoice, type RecipeEdit, writeRecipe } from './writer.js';

/** The contents type of a chest the recipe lays or empties: 21 of the 35 chests standing in the areas the
 *  shipped maps' chest rules watch hold it, and it gives nothing, so the chest hands out only the rule's
 *  reward. */
export const EMPTY_CHEST = CHEST_TYPES.empty;

/** What „Skrzynia z własną nagrodą” asks. */
export interface ChestReward {
  /** The node of the chest. */
  readonly at: { readonly hx: number; readonly hy: number };
  /** The chest: the `[GfxLandscape]` name of the one standing at the node, or of the one the recipe lays
   *  there, and whether its own contents hand out something, which the recipe takes out so the chest pays
   *  only the rule's reward. A chest the recipe lays is empty. */
  readonly chest: { readonly name: string; readonly stands: boolean; readonly full: boolean };
  /** The seat that gets the reward. */
  readonly player: Seat;
  /** What the seat gets; men or a vehicle appear at a point the recipe makes at the chest. */
  readonly reward: Reward | null;
  readonly after: Omit<Outcome, 'reveal'>;
}

/** The names the recipe writes in the author's language: its folder's, its rule's, a new page's, and
 *  the area and the point it makes at the chest. */
interface ChestNames {
  readonly folder: FolderChoice;
  readonly rule: string;
  readonly page: string;
  readonly place: string;
}

/**
 * „Skrzynia z własną nagrodą”: one rule, on at start, that holds once no closed chest lies within
 * {@link CHEST_WATCH_RANGE} of the chest, the corpus's 34 rules of `chestInArea` read with „żaden z
 * warunków”: once the chest is opened the seat gets the reward, the next objective is switched on and the
 * page shows. Where no chest stands there the recipe lays an empty one, and it empties a chest standing
 * there whose contents hand out something, both in the same step.
 */
export function chestReward(
  map: MapContent,
  subMap: SubMapId | null,
  values: ChestReward,
  names: ChestNames,
  people: PeopleIndex,
): RecipeEdit {
  const { hx, hy } = values.at;
  const written = writeRecipe(map, subMap, names.folder, (writer) => {
    const area = writer.place({
      place: { kind: 'area', hx, hy, range: CHEST_WATCH_RANGE },
      label: names.place,
    });
    const reward = values.reward === null ? [] : rewardLines(writer, values.player, values.reward, people);
    const after = outcomeLines(writer, { ...values.after, reveal: null }, names.page);
    const [id] = writer.ruleIds(1) ?? [];
    if (area === null || reward === null || after === null || id === undefined) return [];
    return [
      {
        id,
        label: names.rule,
        active: true,
        require: 'none',
        conditions: [{ kind: 'chestInArea', area }],
        actions: [...reward, ...after],
      },
    ];
  });
  const { chest } = values;
  if (written.refused !== null || (chest.stands && !chest.full)) return written;
  return { ...written, objects: [{ hx, hy, name: chest.name, level: MIN_OBJECT_LEVEL, chest: EMPTY_CHEST }] };
}
