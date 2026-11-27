import type { SubMapId } from '@open-northland/data/map-format';
import type { MapContent } from '../../model/index.js';
import { type PageChoice, type RecipeEdit, writeRecipe } from './writer.js';

/** What „Odprawa na start” asks (RULES.md section 5, recipe 1). */
export interface OpeningBriefing {
  readonly page: PageChoice;
  /** The main objective the mission objectives list until the match is won; blank for none. */
  readonly objective: string;
}

/** The names the recipe writes, in the author's language: its folder's, its rule's and a new page's. */
export interface OpeningNames {
  readonly folder: string;
  readonly rule: string;
  readonly page: string;
}

/**
 * „Odprawa na start”: one rule, on at start, that shows the page and opens the mission book on it.
 * With a main objective the rule is shown in the mission objectives with it; the game keeps such a
 * rule, whose only condition always holds, listed until the match is won, so the rule holds that
 * condition as the corpus's 134 opening rules do.
 */
export function openingBriefing(
  map: MapContent,
  subMap: SubMapId | null,
  values: OpeningBriefing,
  names: OpeningNames,
): RecipeEdit {
  return writeRecipe(map, subMap, names.folder, (writer) => {
    const page = writer.page(values.page, names.page);
    const ids = writer.ruleIds(1);
    const goal = values.objective.trim() === '' ? undefined : writer.text(values.objective);
    const [id] = ids ?? [];
    if (page === null || id === undefined || goal === null) return [];
    return [
      {
        id,
        label: names.rule,
        active: true,
        conditions: [{ op: 'True' }],
        actions: [{ op: 'PlayCutscene', page, replay: true }],
        ...(goal === undefined ? {} : { goal }),
      },
    ];
  });
}
