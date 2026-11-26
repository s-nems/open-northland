import type { RuleId } from '@open-northland/data/map-format';
import type { ScriptIndex, Use } from '@open-northland/editor/rules';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../../i18n/index.js';
import { type MapNames, seatText } from '../names.js';

/** A line of a rule that names a place, a group, a tribute or a signal, and whether the game leaves its
 *  rule out. */
export interface ThingLine {
  readonly rule: RuleId;
  readonly list: 'conditions' | 'actions';
  readonly index: number;
  readonly skipped: boolean;
}

export type LineUse = Extract<Use, { readonly where: 'line' }>;

export function lineOf(use: LineUse): ThingLine {
  return { rule: use.rule, list: use.list, index: use.index, skipped: use.skipped };
}

/** How many rules name `id` in their lines or their goal text, each once. */
export function rulesNaming(index: ScriptIndex, id: string): number {
  const rules = new Set<RuleId>();
  for (const use of index.usesOf(id)) if (use.where !== 'computer') rules.add(use.rule);
  return rules.size;
}

/** The seats whose computer plan names `id`, each once, in seat order. */
export function computerUsers(index: ScriptIndex, id: string): readonly number[] {
  return [...new Set(index.usesOf(id).flatMap((use) => (use.where === 'computer' ? [use.seat] : [])))];
}

/** Seats `seats` in running text: „gracz 1 (czerwony), gracz 2 (żółty)”. */
export function computerSeats(
  seats: readonly number[],
  names: MapNames,
  words: EditorMessages['rules'],
): string {
  return seats
    .map((seat) => formatMessage(words.things.computerSeat, { seat: seatText(names, words, seat) }))
    .join(words.vocabulary.values.list);
}
