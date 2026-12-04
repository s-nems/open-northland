import type { Seat, SubMapId } from '@open-northland/data';
import type { ActionLine } from '@open-northland/map-format';
import type { MapContent } from '../../model/index.js';
import { NO_OUTCOME, oneRule, pageLines } from './outcome.js';
import { type Trigger, triggerLines } from './trigger.js';
import { type FolderChoice, type PageChoice, type RecipeEdit, writeRecipe } from './writer.js';

/** What „Wygrana po celu” asks. */
interface Victory {
  readonly winner: Seat;
  readonly trigger: Trigger;
  /** The page shown before the win; null for none. */
  readonly page: PageChoice | null;
}

/** The names the recipe writes in the author's language: its folder's, its rule's and a new page's. */
interface VictoryNames {
  readonly folder: FolderChoice;
  readonly rule: string;
  readonly page: string;
}

/**
 * „Wygrana po celu”: one rule, on at start: once the trigger holds, the page shows, the seat wins and
 * every rule switches off, the corpus's 198 rules of `winMatch`, most of them after another rule fired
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
    const page = pageLines(writer, values.page, names.page);
    const won: ActionLine[] = [{ kind: 'winMatch', seat: values.winner }, { kind: 'switchOffAllRules' }];
    return oneRule(writer, names, conditions, page === null ? null : [...page, ...won], NO_OUTCOME);
  });
}
