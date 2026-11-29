import type { Seat, SubMapId } from '@open-northland/data/map-format';
import type { MapContent } from '../../model/index.js';
import { type Outcome, outcomeLines } from './outcome.js';
import { type Reward, rewardLines } from './rewards.js';
import { type RecipeEdit, writeRecipe } from './writer.js';

/** The hexes round the chest the rule watches: the corpus's chest areas take 0 to 2, most of them 1. */
export const CHEST_REACH = 1;
/** The contents type of a chest the recipe lays: the one 25 of the corpus's 31 chests a rule rewards
 *  hold, which the game's chest table gives nothing for, so the chest hands out only the rule's reward. */
export const EMPTY_CHEST = 13;

/** What „Skrzynia z własną nagrodą” asks. */
export interface ChestReward {
  /** The node of the chest. */
  readonly at: { readonly hx: number; readonly hy: number };
  /** The `[GfxLandscape]` name of the chest the recipe lays at the node, empty; null where a chest
   *  stands there already. */
  readonly lays: string | null;
  /** The seat that gets the reward. */
  readonly player: Seat;
  /** What the seat gets; men or a vehicle appear at a point the recipe makes at the chest. */
  readonly reward: Reward | null;
  readonly after: Omit<Outcome, 'reveal'>;
}

/** The names the recipe writes in the author's language: its folder's, its rule's, a new page's, and
 *  the area and the point it makes at the chest. */
export interface ChestNames {
  readonly folder: string;
  readonly rule: string;
  readonly page: string;
  readonly place: string;
}

/**
 * „Skrzynia z własną nagrodą”: one rule, on at start, that holds once no closed chest lies within
 * {@link CHEST_REACH} of the chest, the corpus's 34 rules of `ChestNearPos` read with „żaden z
 * warunków”: once the chest is opened the seat gets the reward, the next objective is switched on and the
 * page shows. Where no chest stands there, the recipe lays an empty one in the same step.
 */
export function chestReward(
  map: MapContent,
  subMap: SubMapId | null,
  values: ChestReward,
  names: ChestNames,
): RecipeEdit {
  const { hx, hy } = values.at;
  const written = writeRecipe(map, subMap, names.folder, (writer) => {
    const area = writer.place({ place: { kind: 'area', hx, hy, range: CHEST_REACH }, label: names.place });
    const reward = values.reward === null ? [] : rewardLines(writer, values.player, values.reward);
    const after = outcomeLines(writer, { ...values.after, reveal: null }, names.page);
    const [id] = writer.ruleIds(1) ?? [];
    if (area === null || reward === null || after === null || id === undefined) return [];
    return [
      {
        id,
        label: names.rule,
        active: true,
        require: 'none',
        conditions: [{ op: 'ChestNearPos', area }],
        actions: [...reward, ...after],
      },
    ];
  });
  if (written.refused !== null || values.lays === null) return written;
  return { ...written, objects: [{ hx, hy, name: values.lays, level: EMPTY_CHEST }] };
}
