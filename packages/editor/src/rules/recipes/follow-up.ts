import type { SubMapId } from '@open-northland/data';
import type { MapContent } from '../../model/index.js';
import { type Outcome, oneRule } from './outcome.js';
import { type Trigger, triggerLines } from './trigger.js';
import { type FolderChoice, type RecipeEdit, writeRecipe } from './writer.js';

/** What a recipe of one event and what follows it asks: „Gracz pokonany”, „Zabij grupę” and
 *  „Wiadomość po czasie”. */
export interface FollowUp {
  readonly trigger: Trigger;
  /** At least one part of it. */
  readonly after: Outcome;
}

/** The names the recipe writes in the author's language: its folder's, its rule's and a new page's. */
interface FollowUpNames {
  readonly folder: FolderChoice;
  readonly rule: string;
  readonly page: string;
}

/**
 * One rule, on at start: once the trigger holds, the area is revealed, the next objective switched on
 * and shown, and the page shows, as the corpus's rules after a seat out of the game (197), a group died
 * (208) or a time (91) mostly do.
 */
export function followUp(
  map: MapContent,
  subMap: SubMapId | null,
  values: FollowUp,
  names: FollowUpNames,
): RecipeEdit {
  const { after } = values;
  if (after.reveal === null && after.next === null && after.page === null)
    throw new RangeError('rules: a follow-up does at least one thing');
  return writeRecipe(map, subMap, names.folder, (writer) =>
    oneRule(writer, names, triggerLines(writer, values.trigger), [], after),
  );
}
