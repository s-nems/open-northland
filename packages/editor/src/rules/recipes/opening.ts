import type { SubMapId } from '@open-northland/data';
import type { MapContent } from '../../model/index.js';
import { type Outcome, outcomeLines } from './outcome.js';
import {
  blankText,
  type FolderChoice,
  type PageChoice,
  type RecipeEdit,
  type RecipeText,
  writeRecipe,
} from './writer.js';

/** What „Odprawa na start” asks. */
interface OpeningBriefing {
  readonly page: PageChoice;
  /** The main objective the mission objectives list until the match is won; blank for none. */
  readonly objective: RecipeText;
  /** An area or the whole map revealed at the start, and the first objective switched on and shown. */
  readonly after: Omit<Outcome, 'page'>;
}

/** The names the recipe writes, in the author's language: its folder's, its rule's and a new page's. */
interface OpeningNames {
  readonly folder: FolderChoice;
  readonly rule: string;
  readonly page: string;
}

/**
 * „Odprawa na start”: one rule, on at start, that shows the page and opens the mission book on it, then
 * reveals and switches on the first objective where asked. With a main objective the rule is shown in
 * the mission objectives with it; the game keeps such a rule, whose only condition always holds, listed
 * until the match is won, so the rule holds that condition as the corpus's 134 opening rules do.
 */
export function openingBriefing(
  map: MapContent,
  subMap: SubMapId | null,
  values: OpeningBriefing,
  names: OpeningNames,
): RecipeEdit {
  return writeRecipe(map, subMap, names.folder, (writer) => {
    const page = writer.page(values.page, names.page);
    const after = outcomeLines(writer, { ...values.after, page: null }, names.page);
    const ids = writer.ruleIds(1);
    const goal = blankText(values.objective, writer.language) ? undefined : writer.text(values.objective);
    const [id] = ids ?? [];
    if (page === null || after === null || id === undefined || goal === null) return [];
    return [
      {
        id,
        label: names.rule,
        active: true,
        conditions: [{ kind: 'always' }],
        actions: [{ kind: 'showPage', page, current: true }, ...after],
        ...(goal === undefined ? {} : { goal }),
      },
    ];
  });
}
