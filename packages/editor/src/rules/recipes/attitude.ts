import type { ResultLine, Seat, SubMapId } from '@open-northland/data/map-format';
import type { MapContent } from '../../model/index.js';
import type { Stance } from '../../players/relations.js';
import { shortcutLines } from '../script/shortcuts.js';
import { type Trigger, triggerLines } from './trigger.js';
import { type PageChoice, type RecipeEdit, writeRecipe } from './writer.js';

/** What „Zmiana stosunku” asks (RULES.md section 5, recipe 8). */
export interface AttitudeChange {
  readonly player: Seat;
  readonly other: Seat;
  readonly stance: Stance;
  /** After a time, once another rule fired, or once a seat met another. */
  readonly trigger: Extract<Trigger, { readonly kind: 'time' | 'rule' | 'met' }>;
  /** The two seats can change the attitude no more afterwards. */
  readonly lock: boolean;
  /** The page shown after the change; null for none. */
  readonly page: PageChoice | null;
}

/** The names the recipe writes in the author's language: its folder's, its rule's and a new page's. */
export interface AttitudeNames {
  readonly folder: string;
  readonly rule: string;
  readonly page: string;
}

/**
 * „Zmiana stosunku”: one rule, on at start, that sets the attitude of each seat toward the other, as
 * „w obie strony” writes it, then locks it between them where asked and shows the page.
 */
export function attitudeChange(
  map: MapContent,
  subMap: SubMapId | null,
  values: AttitudeChange,
  names: AttitudeNames,
): RecipeEdit {
  const { player, other } = values;
  if (player === other) throw new RangeError(`rules: an attitude names two seats, not ${player} twice`);
  return writeRecipe(map, subMap, names.folder, (writer) => {
    const conditions = triggerLines(writer, values.trigger);
    const page = values.page === null ? undefined : writer.page(values.page, names.page);
    const [id] = writer.ruleIds(1) ?? [];
    if (conditions === null || page === null || id === undefined) return [];
    const set = shortcutLines('bothWays', {
      op: 'SetDiplomacy',
      player,
      otherPlayer: other,
      stance: values.stance,
    });
    const locked: ResultLine[] = values.lock
      ? [{ op: 'SetDiplomacyNotChangeableFlag', player, otherPlayer: other, flag: true }]
      : [];
    const shown: ResultLine[] = page === undefined ? [] : [{ op: 'PlayCutscene', page, replay: false }];
    return [{ id, label: names.rule, active: true, conditions, actions: [...set, ...locked, ...shown] }];
  });
}
