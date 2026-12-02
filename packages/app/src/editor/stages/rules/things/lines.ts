import type { Seat } from '@open-northland/data';
import type { RuleId } from '@open-northland/data/map-format';
import type { ScriptIndex, Use } from '@open-northland/editor/rules';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import type { MapNames } from '../names.js';

/** A line of a rule that names a place, a group, a tribute or a signal, and whether the game leaves its
 *  rule out. */
export interface ThingLine {
  readonly rule: RuleId;
  readonly list: 'conditions' | 'actions';
  readonly index: number;
  readonly skipped: boolean;
}

export type LineUse = Extract<Use, { readonly where: 'line' }>;

/** A field of a computer seat's plan that names a thing: the seat, and where the field lies in its plan. */
export interface PlanUse {
  readonly seat: Seat;
  readonly path: readonly (string | number)[];
}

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

/** The first field of each seat's plan that names `id`, in seat order. */
export function planUses(index: ScriptIndex, id: string): readonly PlanUse[] {
  const first = new Map<Seat, PlanUse>();
  for (const use of index.usesOf(id))
    if (use.where === 'computer' && !first.has(use.seat))
      first.set(use.seat, { seat: use.seat, path: use.path });
  return [...first.values()];
}

/** Seats `seats` in running text: „gracz 1 (czerwony), gracz 2 (żółty)”. */
export function computerSeats(
  seats: readonly number[],
  names: MapNames,
  words: EditorMessages['rules'],
): string {
  return seats.map((seat) => names.seatText(seat)).join(words.vocabulary.values.list);
}
