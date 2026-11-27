import type { GoalLine, ResultLine, Seat, SubMapId } from '@open-northland/data/map-format';
import type { MapContent } from '../../model/index.js';
import { type Reward, rewardLines } from './rewards.js';
import { reachedLine } from './trigger.js';
import {
  type PageChoice,
  type PlaceChoice,
  type RecipeEdit,
  type RecipeWriter,
  writeRecipe,
} from './writer.js';

/** What an objective asks of its seat (RULES.md section 5, recipe 4): goods brought to an area, someone
 *  in an area, a number of a building, or a number of inhabitants. */
export type Ask =
  | {
      readonly kind: 'goods';
      readonly good: string;
      readonly amount: number;
      readonly area: PlaceChoice<'area'>;
    }
  | { readonly kind: 'reach'; readonly area: PlaceChoice<'area'> }
  | { readonly kind: 'build'; readonly houseType: string; readonly amount: number }
  | { readonly kind: 'people'; readonly amount: number };

/** What „Cel z nagrodą” asks. */
export interface ObjectiveWithReward {
  readonly player: Seat;
  /** The objective's text in the mission objectives, in the map's language. */
  readonly text: string;
  readonly ask: Ask;
  readonly reward: Reward;
  /** The page shown once the objective is met; null for none. */
  readonly page: PageChoice | null;
}

/** The names the recipe writes in the author's language: its folder's, its rule's and a new page's. */
export interface ObjectiveNames {
  readonly folder: string;
  readonly rule: string;
  readonly page: string;
}

/** The condition of `ask` for `player`, its place made through `writer`; null once the map ran out of
 *  room for it. A building counted joins no group. */
function askLine(writer: RecipeWriter, player: Seat, ask: Ask): GoalLine | null {
  switch (ask.kind) {
    case 'goods': {
      const area = writer.place(ask.area);
      return area === null
        ? null
        : { op: 'NumberOfGoodsInArea', player, good: ask.good, amount: ask.amount, area };
    }
    case 'reach': {
      const area = writer.place(ask.area);
      return area === null ? null : reachedLine(writer, { seat: player }, area);
    }
    case 'build':
      return {
        op: 'BuildHouses',
        player,
        houseType: ask.houseType,
        amount: ask.amount,
        buildings: 'untagged',
      };
    case 'people':
      return { op: 'Population', player, amount: ask.amount };
  }
}

/**
 * „Cel z nagrodą”: one rule, on at start and shown in the mission objectives with its text: once the
 * seat does what is asked, it gets the reward, then the page shows. The usual asks of the corpus are
 * `NumberOfGoodsInArea`, `FindPosByHumans` and `BuildHouses`.
 */
export function objectiveWithReward(
  map: MapContent,
  subMap: SubMapId | null,
  values: ObjectiveWithReward,
  names: ObjectiveNames,
): RecipeEdit {
  return writeRecipe(map, subMap, names.folder, (writer) => {
    const condition = askLine(writer, values.player, values.ask);
    const reward = rewardLines(writer, values.player, values.reward);
    const page = values.page === null ? undefined : writer.page(values.page, names.page);
    const goal = writer.text(values.text);
    const [id] = writer.ruleIds(1) ?? [];
    if (condition === null || reward === null || page === null || goal === null || id === undefined)
      return [];
    const shown: ResultLine[] = page === undefined ? [] : [{ op: 'PlayCutscene', page, replay: false }];
    return [
      { id, label: names.rule, active: true, conditions: [condition], actions: [...reward, ...shown], goal },
    ];
  });
}
