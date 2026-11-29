import type { ResultLine, Seat, SubMapId } from '@open-northland/data/map-format';
import type { MapContent } from '../../model/index.js';
import { NO_OUTCOME, oneRule } from './outcome.js';
import { type Trigger, triggerLines } from './trigger.js';
import { type PageChoice, type RecipeEdit, writeRecipe } from './writer.js';

/** What „Wygrana po celu” asks. */
export interface Victory {
  readonly winner: Seat;
  readonly trigger: Trigger;
  /** The page shown before the win; null for none. */
  readonly page: PageChoice | null;
}

/** The names the recipe writes in the author's language: its folder's, its rule's and a new page's. */
export interface VictoryNames {
  readonly folder: string;
  readonly rule: string;
  readonly page: string;
}

/**
 * „Wygrana po celu”: one rule, on at start: once the trigger holds, the page shows, the seat wins and
 * every rule switches off, the corpus's 198 rules of `MissionWon`, most of them after another rule fired
 * or someone reached a place, and the pairing „Porażka po śmierci postaci” writes for a defeat.
 */
export function victory(
  map: MapContent,
  subMap: SubMapId | null,
  values: Victory,
  names: VictoryNames,
): RecipeEdit {
  return writeRecipe(map, subMap, names.folder, (writer) => {
    const conditions = triggerLines(writer, values.trigger);
    const page = values.page === null ? undefined : writer.page(values.page, names.page);
    if (page === null) return [];
    const won: ResultLine[] = [
      ...(page === undefined ? [] : [{ op: 'PlayCutscene', page, replay: false } as const]),
      { op: 'MissionWon', player: values.winner },
      { op: 'DisableAll' },
    ];
    return oneRule(writer, names, conditions, won, NO_OUTCOME);
  });
}
