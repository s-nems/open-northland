import type { ResultLine, Seat, SubMapId } from '@open-northland/data/map-format';
import type { MapContent } from '../../model/index.js';
import { type Trigger, triggerLines } from './trigger.js';
import { type PageChoice, type RecipeEdit, writeRecipe } from './writer.js';

/** What „Wioska się przyłącza” asks (RULES.md section 5, recipe 9). */
export interface VillageJoins {
  /** The seat that hands over everything it has. */
  readonly village: Seat;
  /** The seat that takes it over. */
  readonly player: Seat;
  /** Once the player met the village, reached an area, or an objective's rule fired. */
  readonly trigger: Extract<Trigger, { readonly kind: 'met' | 'reached' | 'rule' }>;
  /** The page shown after the village joined; null for none. */
  readonly page: PageChoice | null;
}

/** The names the recipe writes in the author's language: its folder's, its rule's and a new page's. */
export interface VillageNames {
  readonly folder: string;
  readonly rule: string;
  readonly page: string;
}

/** „Wioska się przyłącza”: one rule, on at start: once the trigger holds, the player takes over
 *  everything of the village's seat, people, buildings and vehicles, then the page shows. */
export function villageJoins(
  map: MapContent,
  subMap: SubMapId | null,
  values: VillageJoins,
  names: VillageNames,
): RecipeEdit {
  const { village, player } = values;
  if (village === player) throw new RangeError(`rules: a village joins another seat, not ${player} itself`);
  return writeRecipe(map, subMap, names.folder, (writer) => {
    const conditions = triggerLines(writer, values.trigger);
    const page = values.page === null ? undefined : writer.page(values.page, names.page);
    const [id] = writer.ruleIds(1) ?? [];
    if (conditions === null || page === null || id === undefined) return [];
    const shown: ResultLine[] = page === undefined ? [] : [{ op: 'PlayCutscene', page, replay: false }];
    return [
      {
        id,
        label: names.rule,
        active: true,
        conditions,
        actions: [{ op: 'ChangePlayerPlayerId', player: village, otherPlayer: player }, ...shown],
      },
    ];
  });
}
