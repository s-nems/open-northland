import type { RuleId } from '@open-northland/data/map-format';
import type { ScriptIndex, Use } from '@open-northland/editor/rules';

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
