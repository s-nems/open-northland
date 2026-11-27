import type { ResultLine, Seat, SubMapId } from '@open-northland/data/map-format';
import type { MapContent } from '../../model/index.js';
import { type GroupChoice, type PageChoice, type RecipeEdit, writeRecipe } from './writer.js';

/** What „Porażka po śmierci postaci” asks (RULES.md section 5, recipe 2). */
export interface DefeatOnDeath {
  /** The character: a people group, or the placed person the recipe puts into a new one. */
  readonly hero: GroupChoice;
  readonly loser: Seat;
  /** The page shown before the defeat; null for none. */
  readonly page: PageChoice | null;
}

/** The names the recipe writes in the author's language: its folder's, its rule's and a new page's. */
export interface DefeatNames {
  readonly folder: string;
  readonly rule: string;
  readonly page: string;
}

/**
 * „Porażka po śmierci postaci”: one rule, on at start: once nobody of the character's group lives, the
 * page shows, the seat loses and every rule switches off, the corpus's pairing of `HumansDied` with
 * `MissionFailed` and `DisableAll`.
 */
export function defeatOnDeath(
  map: MapContent,
  subMap: SubMapId | null,
  values: DefeatOnDeath,
  names: DefeatNames,
): RecipeEdit {
  return writeRecipe(map, subMap, names.folder, (writer) => {
    const group = writer.group(values.hero, 'people');
    const page = values.page === null ? undefined : writer.page(values.page, names.page);
    const [id] = writer.ruleIds(1) ?? [];
    if (group === null || page === null || id === undefined) return [];
    const shown: ResultLine[] = page === undefined ? [] : [{ op: 'PlayCutscene', page, replay: false }];
    return [
      {
        id,
        label: names.rule,
        active: true,
        conditions: [{ op: 'HumansDied', people: group }],
        actions: [...shown, { op: 'MissionFailed', player: values.loser }, { op: 'DisableAll' }],
      },
    ];
  });
}
