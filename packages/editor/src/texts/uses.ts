import {
  type ButtonId,
  blockTexts,
  type CounterOption,
  type CounterRef,
  type GroupId,
  LINE_TARGETS,
  type PageBlock,
  type PageId,
  type QuestionId,
  type Rule,
  type RuleId,
  storedIn,
  type TextId,
} from '@open-northland/map-format';
import type { ScopeDocuments } from '../model/index.js';
import type { ActionKind, ConditionKind } from '../rules/catalogue.js';
import { listedCounters } from '../rules/script/counters.js';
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
  /** The title of a counter's option in the menu, or of one of its choices. */
  | { readonly kind: 'option'; readonly counter: CounterRef }
  /** A button's caption or the longer text its hover shows. */
  | { readonly kind: 'button'; readonly button: ButtonId; readonly field: 'text' | 'hint' }
  /** A question's title, the longer text under it, or the words of one of its answers. */
  | ({ readonly kind: 'question'; readonly question: QuestionId } & QuestionField)
  /** A heading's or a paragraph's words by the block's kind, or a spoken line's speaker. */
  | { readonly kind: 'page'; readonly page: PageId; readonly block: TextBlock['kind'] | 'speaker' };

/** A text of a question: its title, the longer text under it, or the words of answer `answer`, counted
 *  from 1. */
export type QuestionField =
  | { readonly field: 'title' }
  | { readonly field: 'text' }
  | { readonly field: 'answer'; readonly answer: number };

/** A block of an editor page that names a text: a heading or a paragraph of some kind. */
export type TextBlock = Extract<PageBlock, { readonly text: TextId }>;

export function isTextBlock(block: PageBlock | undefined): block is TextBlock {
  return block !== undefined && block.kind !== 'picture' && block.kind !== 'voice' && block.kind !== 'blank';
}

/** The texts `option` names: its title, then each choice's. */
export const optionTexts = (option: CounterOption): readonly TextId[] =>
  [option, ...option.choices].map(({ title }) => title);

/** Whether the game shows a text where `use` names it: a skipped rule plays as an empty rule, and the
 *  game reads a seat's short name nowhere. */
export function showsText(use: TextUse): boolean {
  if (use.kind === 'seatShortName') return false;
  return !('skipped' in use && use.skipped);
}

/** Each rule's text uses, kept while the rule is the same object: an edit replaces only the rules it
 *  changes, so reading the uses again reads the lines of those alone. */
const usesOfRule = new WeakMap<Rule, readonly (readonly [TextId, TextUse])[]>();

/** The texts rule `rule` names, its lines in order, then its goal text. */
function ruleTextUses(rule: Rule): readonly (readonly [TextId, TextUse])[] {
  const known = usesOfRule.get(rule);
  if (known !== undefined) return known;
  const uses: (readonly [TextId, TextUse])[] = [];
  const skipped = rule.skip === true;
  forEachTypedLine(rule, ({ list, index, line, fields }) => {
    for (const field of fields) {
      const value = referentIn(field, storedIn(line, field));
      if (LINE_TARGETS[field.value] !== 'text' || typeof value !== 'string') continue;
      // A text field holds a text id, none where it may show no text, or null while unfilled.
      uses.push([
        value as TextId,
        { kind: 'line', rule: rule.id, skipped, list, index, lineKind: line.kind },
      ]);
    }
  });
  if (rule.objective !== undefined)
    uses.push([rule.objective, { kind: 'objective', rule: rule.id, skipped }]);
  usesOfRule.set(rule, uses);
  return uses;
}

/**
 * Every text the scope's script and briefing name, each with its uses in the order the documents hold
 * them: the seats, the rules in run order (a rule's lines, then its goal text), the groups, the counters'
 * options, the buttons, the questions, then the pages. The same fields the format's reference check reads.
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
  for (const folder of script.folders)
    for (const rule of folder.rules) for (const [id, use] of ruleTextUses(rule)) add(id, use);
  for (const group of script.groups) {
    if (group.kind === 'people') add(group.name, { kind: 'groupName', group: group.id });
  }
  for (const { id, option } of listedCounters(script)) {
    if (option === undefined) continue;
    for (const text of optionTexts(option)) add(text, { kind: 'option', counter: id });
  }
  for (const { id, text, hint } of script.buttons ?? []) {
    add(text, { kind: 'button', button: id, field: 'text' });
    add(hint, { kind: 'button', button: id, field: 'hint' });
  }
  for (const { id, title, text, answers } of script.questions ?? []) {
    add(title, { kind: 'question', question: id, field: 'title' });
    add(text, { kind: 'question', question: id, field: 'text' });
    for (const [at, answer] of answers.entries())
      add(answer.text, { kind: 'question', question: id, field: 'answer', answer: at + 1 });
  }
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
