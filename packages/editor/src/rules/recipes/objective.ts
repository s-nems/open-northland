import type { PeopleIndex, Seat, SubMapId } from '@open-northland/data';
import type { ConditionLine } from '@open-northland/map-format';
import type { MapContent } from '../../model/index.js';
import { KEEP_GROUPS } from '../catalogue.js';
import { type Outcome, outcomeLines } from './outcome.js';
import { type Reward, rewardLines } from './rewards.js';
import { type Trigger, triggerLines } from './trigger.js';
import {
  blankText,
  type FolderChoice,
  type PlaceChoice,
  type RecipeEdit,
  type RecipeText,
  type RecipeWriter,
  writeRecipe,
} from './writer.js';

/** The trigger kinds an objective may ask for: someone in an area, a tribute paid, a seat out of the
 *  game, a seat met, a group killed. */
type AskedTrigger = Extract<Trigger, { readonly kind: 'reached' | 'tribute' | 'defeated' | 'met' | 'died' }>;

/** What an objective asks of its seat: goods brought to an area, a number of a building, a number of
 *  inhabitants, or what a trigger waits for. */
export type Ask =
  | {
      readonly kind: 'goods';
      readonly good: string;
      readonly amount: number;
      readonly area: PlaceChoice<'area'>;
    }
  | { readonly kind: 'build'; readonly houseType: string; readonly amount: number }
  | { readonly kind: 'people'; readonly amount: number }
  | AskedTrigger;

/** What „Cel do wykonania” asks. */
export interface Objective {
  readonly player: Seat;
  /** The objective's text in the mission objectives; blank in the map's language for an objective the
   *  mission objectives do not list. */
  readonly text: RecipeText;
  /** Whether the objective waits from the start; otherwise it waits once another rule switches it on,
   *  as „Włącz następny cel” of another recipe does. */
  readonly active: boolean;
  readonly ask: Ask;
  /** What the seat gets once the objective is met; null for nothing. */
  readonly reward: Reward | null;
  /** The next objective and the page once it is met; it reveals nothing beside the reward. */
  readonly after: Omit<Outcome, 'reveal'>;
}

/** The names the recipe writes in the author's language: its folder's, its rule's and a new page's. */
interface ObjectiveNames {
  readonly folder: FolderChoice;
  readonly rule: string;
  readonly page: string;
}

/** The condition of `ask` for `player`, what it names made or checked through `writer`; null once the
 *  map ran out of room for it or lost what it names. A building counted keeps its groups. */
function askLines(writer: RecipeWriter, player: Seat, ask: Ask): readonly ConditionLine[] | null {
  switch (ask.kind) {
    case 'goods': {
      const area = writer.place(ask.area);
      return area === null
        ? null
        : [{ kind: 'goodsAmountInArea', seat: player, good: ask.good, amount: ask.amount, area }];
    }
    case 'build':
      return [
        {
          kind: 'buildingCount',
          seat: player,
          houseType: ask.houseType,
          count: ask.amount,
          into: KEEP_GROUPS,
        },
      ];
    case 'people':
      return [{ kind: 'inhabitantCount', seat: player, count: ask.amount }];
    default:
      return triggerLines(writer, ask);
  }
}

/**
 * „Cel do wykonania”: one rule, on at the start or switched on later by another rule, and listed in the
 * mission objectives with its text where it has one: once the seat does what is asked, it gets the
 * reward, switches on and shows the next objective, then the page shows. The usual asks of the corpus
 * are `goodsAmountInArea`, `groupInArea`, `buildingCount` and `tributePaid`.
 */
export function objective(
  map: MapContent,
  subMap: SubMapId | null,
  values: Objective,
  names: ObjectiveNames,
  people: PeopleIndex,
): RecipeEdit {
  return writeRecipe(map, subMap, names.folder, (writer) => {
    const conditions = askLines(writer, values.player, values.ask);
    const reward = values.reward === null ? [] : rewardLines(writer, values.player, values.reward, people);
    const after = outcomeLines(writer, { ...values.after, reveal: null }, names.page);
    const listed = !blankText(values.text, writer.language);
    const goal = listed ? writer.text(values.text) : undefined;
    const [id] = writer.ruleIds(1) ?? [];
    if (conditions === null || reward === null || after === null || goal === null || id === undefined)
      return [];
    return [
      {
        id,
        label: names.rule,
        active: values.active,
        conditions,
        actions: [...reward, ...after],
        ...(goal === undefined ? {} : { goal }),
      },
    ];
  });
}
