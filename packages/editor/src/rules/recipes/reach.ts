import type { Place, ResultLine, Rule, RuleId, Seat, SubMapId } from '@open-northland/data/map-format';
import type { MapContent } from '../../model/index.js';
import { revealedArea } from './reveal.js';
import { type Reacher, reachedLine } from './trigger.js';
import { type PageChoice, type PlaceChoice, type RecipeEdit, writeRecipe } from './writer.js';

/** What „Dotrzyj do miejsca” asks (RULES.md section 5, recipe 6): whose units, the area, and what happens
 *  once they are there, at least one of the three. */
export interface ReachPlace {
  readonly who: Reacher;
  readonly area: PlaceChoice<'area'>;
  /** The page shown; null for none. */
  readonly page: PageChoice | null;
  /** An area, or the whole map, revealed to a seat; null for none. */
  readonly reveal: { readonly player: Seat; readonly area: PlaceChoice<'area'> | 'wholeMap' } | null;
  /** The next objective: a rule of the map switched on and shown in the mission objectives; null for none. */
  readonly next: RuleId | null;
}

/** Whether `rule` can be the next objective: off at the start, so switching it on starts it, and with a
 *  text the mission objectives show once it is shown there. */
export const nextObjective = (rule: Rule): boolean => !rule.active && rule.goalText !== undefined;

/** The names the recipe writes in the author's language: its folder's, its rule's after the area it
 *  waits for, and a new page's. */
export interface ReachNames {
  readonly folder: string;
  readonly rule: (area: Place) => string;
  readonly page: string;
}

/**
 * „Dotrzyj do miejsca”: one rule, on at start: once a seat has someone in the area, or someone of a
 * group is there, the corpus's two most used conditions after a time, it reveals, switches on and
 * shows the next objective, then shows the page, as the author chose.
 */
export function reachPlace(
  map: MapContent,
  subMap: SubMapId | null,
  values: ReachPlace,
  names: ReachNames,
): RecipeEdit {
  if (values.page === null && values.reveal === null && values.next === null)
    throw new RangeError('rules: reaching a place does at least one thing');
  return writeRecipe(map, subMap, names.folder, (writer) => {
    const area = writer.place(values.area);
    const reached = area === null ? null : reachedLine(writer, values.who, area);
    const { reveal } = values;
    const revealed = reveal === null ? undefined : revealedArea(writer, reveal.area);
    const next = values.next === null ? undefined : writer.rule(values.next, nextObjective);
    const page = values.page === null ? undefined : writer.page(values.page, names.page);
    const [id] = writer.ruleIds(1) ?? [];
    const place = writer.script().places.find((each) => each.id === area);
    if (reached === null || revealed === null || next === null || page === null) return [];
    if (id === undefined || place === undefined) return [];
    const actions: ResultLine[] = [];
    if (reveal !== null && revealed !== undefined)
      actions.push({ op: 'ExploreArea', player: reveal.player, area: revealed });
    if (next !== undefined)
      actions.push({ op: 'ActivateMission', rule: next }, { op: 'SetVisible', rule: next, flag: true });
    if (page !== undefined) actions.push({ op: 'PlayCutscene', page, replay: false });
    return [{ id, label: names.rule(place), active: true, conditions: [reached], actions }];
  });
}
