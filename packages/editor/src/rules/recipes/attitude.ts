import type { Seat, SubMapId } from '@open-northland/data';
import type { ActionLine } from '@open-northland/map-format';
import type { MapContent } from '../../model/index.js';
import type { Stance } from '../../players/relations.js';
import { shortcutLines } from '../script/shortcuts.js';
import { NO_OUTCOME, oneRule } from './outcome.js';
import { type Trigger, triggerLines } from './trigger.js';
import { type FolderChoice, type PageChoice, type RecipeEdit, writeRecipe } from './writer.js';

/** What „Zmiana stosunku” asks. */
interface AttitudeChange {
  readonly player: Seat;
  readonly other: Seat;
  readonly stance: Stance;
  readonly trigger: Trigger;
  /** The two seats can change the attitude no more afterwards. */
  readonly lock: boolean;
  /** The page shown after the change; null for none. */
  readonly page: PageChoice | null;
}

/** The names the recipe writes in the author's language: its folder's, its rule's and a new page's. */
interface AttitudeNames {
  readonly folder: FolderChoice;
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
    const set = shortcutLines('bothWays', {
      kind: 'setStance',
      from: player,
      to: other,
      stance: values.stance,
    });
    const locked: ActionLine[] = values.lock
      ? [{ kind: 'setStanceLocked', a: player, b: other, locked: true }]
      : [];
    const conditions = triggerLines(writer, values.trigger);
    return oneRule(writer, names, conditions, [...set, ...locked], { ...NO_OUTCOME, page: values.page });
  });
}
