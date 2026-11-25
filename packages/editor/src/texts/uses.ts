import {
  type GroupId,
  LINE_TARGETS,
  moduleTexts,
  type PageId,
  type RuleId,
  storedIn,
  type TextId,
} from '@open-northland/data/map-format';
import type { ScopeDocuments } from '../model/index.js';
import type { GoalOp, ResultOp } from '../rules/catalogue.js';
import { forEachTypedLine } from '../rules/script/references.js';

/** Where a scope names a text of its strings document. `skipped` marks a use in a rule „Pomiń w
 *  grze”, which the game plays as an empty rule. */
export type TextUse =
  | { readonly kind: 'seatName' | 'seatShortName'; readonly seat: number }
  | { readonly kind: 'goalText'; readonly rule: RuleId; readonly skipped: boolean }
  | {
      readonly kind: 'line';
      readonly rule: RuleId;
      readonly skipped: boolean;
      readonly list: 'conditions' | 'actions';
      readonly index: number;
      readonly op: GoalOp | ResultOp;
    }
  | { readonly kind: 'groupName'; readonly group: GroupId }
  | { readonly kind: 'module'; readonly path: readonly (string | number)[] }
  | { readonly kind: 'page'; readonly page: PageId; readonly block: 'title' | 'body' };

/** Whether the game shows a text where `use` names it: a skipped rule plays as an empty rule, and the
 *  game reads a seat's short name nowhere. */
export function showsText(use: TextUse): boolean {
  if (use.kind === 'seatShortName') return false;
  return !('skipped' in use && use.skipped);
}

/**
 * Every text the scope's script and briefing name, each with its uses in the order the documents hold
 * them: the seats, the rules in run order (a rule's lines, then its goal text), the groups, the
 * modules, then the pages. The same fields the format's reference check reads.
 */
export function textUses({ script, briefing }: ScopeDocuments): ReadonlyMap<TextId, readonly TextUse[]> {
  const uses = new Map<TextId, TextUse[]>();
  const add = (id: TextId | undefined, use: TextUse): void => {
    if (id === undefined) return;
    const known = uses.get(id);
    if (known === undefined) uses.set(id, [use]);
    else known.push(use);
  };
  for (const { seat, name, shortName } of script.seats) {
    add(name, { kind: 'seatName', seat });
    add(shortName, { kind: 'seatShortName', seat });
  }
  for (const folder of script.folders) {
    for (const rule of folder.rules) {
      const skipped = rule.skip === true;
      forEachTypedLine(rule, ({ list, index, line, fields }) => {
        for (const field of fields) {
          const value = storedIn(line, field.name);
          if (LINE_TARGETS[field.value] !== 'text' || typeof value !== 'string') continue;
          // A text field holds a text id, or null while unfilled.
          add(value as TextId, { kind: 'line', rule: rule.id, skipped, list, index, op: line.op });
        }
      });
      add(rule.goalText, { kind: 'goalText', rule: rule.id, skipped });
    }
  }
  for (const group of script.groups) {
    if (group.kind === 'people') add(group.name, { kind: 'groupName', group: group.id });
  }
  for (const { path, id } of moduleTexts(script.modules)) add(id, { kind: 'module', path });
  for (const page of briefing.pages) {
    if (!('layout' in page)) continue;
    for (const block of page.layout) {
      if (block.kind === 'title' || block.kind === 'body') {
        add(block.text, { kind: 'page', page: page.id, block: block.kind });
      }
    }
  }
  return uses;
}
