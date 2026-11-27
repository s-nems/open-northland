import type { ResultLine, Seat, SubMapId } from '@open-northland/data/map-format';
import type { MapContent } from '../../model/index.js';
import { shortcutLines } from '../script/shortcuts.js';
import { type Trigger, triggerLines } from './trigger.js';
import { type PageChoice, type RecipeEdit, writeRecipe } from './writer.js';

/** What an unlock opens to a seat: a building, a profession or a product. */
export type Unlockable =
  | { readonly kind: 'house'; readonly houseType: string }
  | { readonly kind: 'job'; readonly job: string }
  | { readonly kind: 'good'; readonly good: string };

/** What „Odblokuj budynek, zawód lub wyrób” asks (RULES.md section 5, recipe 10). */
export interface Unlock {
  readonly player: Seat;
  /** The tribe whose building, profession or product it is; the seat's own by default. */
  readonly tribe: string;
  readonly thing: Unlockable;
  /** After a time, once another rule fired, or once someone reached an area. */
  readonly trigger: Extract<Trigger, { readonly kind: 'time' | 'rule' | 'reached' }>;
  /** The page shown after the unlock; null for none. */
  readonly page: PageChoice | null;
}

/** The names the recipe writes in the author's language: its folder's, its rule's and a new page's. */
export interface UnlockNames {
  readonly folder: string;
  readonly rule: string;
  readonly page: string;
}

/** The two lines of „odblokuj” for `thing`: the map ban lifted, then the discovery given. */
function unlockLines(player: Seat, tribe: string, thing: Unlockable): readonly ResultLine[] {
  switch (thing.kind) {
    case 'house':
      return shortcutLines('unlockHouse', { op: 'AllowHouse', player, tribe, houseType: thing.houseType });
    case 'job':
      return shortcutLines('unlockJob', { op: 'AllowJob', player, tribe, job: thing.job });
    case 'good':
      return shortcutLines('unlockGood', { op: 'AllowGood', player, tribe, good: thing.good });
  }
}

/** „Odblokuj”: one rule, on at start, that unlocks the building, profession or product for the seat
 *  when the trigger holds, both its lines as „odblokuj” writes them, then shows the page. */
export function unlock(
  map: MapContent,
  subMap: SubMapId | null,
  values: Unlock,
  names: UnlockNames,
): RecipeEdit {
  return writeRecipe(map, subMap, names.folder, (writer) => {
    const conditions = triggerLines(writer, values.trigger);
    const page = values.page === null ? undefined : writer.page(values.page, names.page);
    const [id] = writer.ruleIds(1) ?? [];
    if (conditions === null || page === null || id === undefined) return [];
    const shown: ResultLine[] = page === undefined ? [] : [{ op: 'PlayCutscene', page, replay: false }];
    const opened = unlockLines(values.player, values.tribe, values.thing);
    return [{ id, label: names.rule, active: true, conditions, actions: [...opened, ...shown] }];
  });
}
