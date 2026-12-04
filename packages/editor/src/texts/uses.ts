import {
  blockTexts,
  type GroupId,
  LINE_TARGETS,
  moduleTexts,
  type PageBlock,
  type PageId,
  type RuleId,
  storedIn,
  type TextId,
} from '@open-northland/map-format';
import type { ScopeDocuments } from '../model/index.js';
import type { ActionKind, ConditionKind } from '../rules/catalogue.js';
import { forEachTypedLine, referentIn } from '../rules/script/references.js';

/** Where a scope names a text of its texts document. `skipped` marks a use in a rule „Pomiń w
 *  grze”, which the game plays as an empty rule. */
export type TextUse =
  | { readonly kind: 'seatName' | 'seatShortName'; readonly seat: number }
  | { readonly kind: 'objective'; readonly rule: RuleId; readonly skipped: boolean }
  | {
      readonly kind: 'line';
      readonly rule: RuleId;
      readonly skipped: boolean;
      readonly list: 'conditions' | 'actions';
      readonly index: number;
      readonly lineKind: ConditionKind | ActionKind;
    }
  | { readonly kind: 'groupName'; readonly group: GroupId }
  | { readonly kind: 'module'; readonly path: readonly (string | number)[] }
  /** A heading's or a paragraph's words by the block's kind, or a spoken line's speaker. */
  | { readonly kind: 'page'; readonly page: PageId; readonly block: TextBlock['kind'] | 'speaker' };

/** A block of an editor page that names a text: a heading or a paragraph of some kind. */
export type TextBlock = Extract<PageBlock, { readonly text: TextId }>;

export function isTextBlock(block: PageBlock | undefined): block is TextBlock {
  return block !== undefined && block.kind !== 'picture' && block.kind !== 'voice' && block.kind !== 'blank';
}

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
          const value = referentIn(field, storedIn(line, field));
          if (LINE_TARGETS[field.value] !== 'text' || typeof value !== 'string') continue;
          // A text field holds a text id, none where it may show no text, or null while unfilled.
          add(value as TextId, { kind: 'line', rule: rule.id, skipped, list, index, lineKind: line.kind });
        }
      });
      add(rule.objective, { kind: 'objective', rule: rule.id, skipped });
    }
  }
  for (const group of script.groups) {
    if (group.kind === 'people') add(group.name, { kind: 'groupName', group: group.id });
  }
  for (const { path, id } of moduleTexts(script.modules)) add(id, { kind: 'module', path });
  for (const page of briefing.pages) {
    if (!('layout' in page)) continue;
    for (const block of page.layout) {
      if (!isTextBlock(block)) continue;
      for (const { field, id } of blockTexts(block))
        add(id, { kind: 'page', page: page.id, block: field === 'speaker' ? 'speaker' : block.kind });
    }
  }
  return uses;
}
