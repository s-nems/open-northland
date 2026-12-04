import type { Seat, SubMapId } from '@open-northland/data';
import type { ActionLine } from '@open-northland/map-format';
import type { MapContent } from '../../model/index.js';
import { NO_OUTCOME, oneRule, pageLines } from './outcome.js';
import {
  type FolderChoice,
  type GroupChoice,
  type PageChoice,
  type RecipeEdit,
  writeRecipe,
} from './writer.js';

/** What „Porażka po śmierci postaci” asks. */
interface DefeatOnDeath {
  /** The character: a people group, or the placed person the recipe puts into a new one. */
  readonly hero: GroupChoice;
  readonly loser: Seat;
  /** The page shown before the defeat; null for none. */
  readonly page: PageChoice | null;
}

/** The names the recipe writes in the author's language: its folder's, its rule's and a new page's. */
interface DefeatNames {
  readonly folder: FolderChoice;
  readonly rule: string;
  readonly page: string;
}

/**
 * „Porażka po śmierci postaci”: one rule, on at start: once nobody of the character's group lives, the
 * page shows, the seat loses and every rule switches off, the corpus's pairing of `peopleGone` with
 * `loseMatch` and `switchOffAllRules`.
 */
export function defeatOnDeath(
  map: MapContent,
  subMap: SubMapId | null,
  values: DefeatOnDeath,
  names: DefeatNames,
): RecipeEdit {
  return writeRecipe(map, subMap, names.folder, (writer) => {
    const group = writer.group(values.hero, 'people');
    const page = pageLines(writer, values.page, names.page);
    const lost: ActionLine[] = [{ kind: 'loseMatch', seat: values.loser }, { kind: 'switchOffAllRules' }];
    return oneRule(
      writer,
      names,
      group === null ? null : [{ kind: 'groupGone', group }],
      page === null ? null : [...page, ...lost],
      NO_OUTCOME,
    );
  });
}
