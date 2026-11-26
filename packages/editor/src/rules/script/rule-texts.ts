import type { Language } from '@open-northland/data';
import {
  type RuleId,
  type ScriptDocument,
  type StringsDocument,
  storedIn,
  TextId,
} from '@open-northland/data/map-format';
import type { IdRefusal } from '../../model/index.js';
import { copiedText, writtenText } from '../../texts/records.js';
import { filledSlot, type SlotLine } from '../slots.js';
import { ruleStep, type TextScriptEdit } from './edit.js';
import { setLine } from './lines.js';
import { ruleEdit, ruleOf, setRule } from './rules.js';

/** An edit of a text a rule names, refused, the documents as they were, when the map has no text id
 *  left for a new text. */
export type RuleTextEdit = TextScriptEdit & { readonly refused: IdRefusal | null };

/**
 * Rule `id`'s mission objective text reads `typed` in `language`, as `writtenText` writes a text: into
 * the text the rule shows, or a new one; an emptied text leaves the rule without one, its record to the
 * Texts stage. A new text the map has no id left for is refused, the rule as it was.
 */
export function setGoalText(
  script: ScriptDocument,
  strings: StringsDocument,
  id: RuleId,
  language: Language,
  typed: string,
): RuleTextEdit {
  const written = writtenText(strings, ruleOf(script, id).goalText, language, typed);
  const edit = setRule(script, id, { setting: 'goalText', value: written.id });
  return { ...edit, baseStrings: strings, records: written.records, refused: written.refused };
}

/** Where a rule names a text: its objective, or a text field of one of its lines. */
export type RuleText =
  | { readonly rule: RuleId; readonly at: 'goal' }
  | {
      readonly rule: RuleId;
      readonly at: 'line';
      readonly list: SlotLine['list'];
      readonly index: number;
      readonly field: string;
    };

/** A text field's value set without a seat changing, so no tribe follows. */
const NO_SEATS = { seatTribe: () => undefined };

/**
 * The text `place` names given a copy of its own, in every language it is written in, so that writing
 * it leaves the other places that share the text as they are. One undo step, „osobny tekst”. Refused,
 * the documents as they were, once the text ids ran out; a place that names no text the map holds
 * stays as it is.
 */
export function ownText(script: ScriptDocument, strings: StringsDocument, place: RuleText): RuleTextEdit {
  const step = ruleStep('ownText');
  const unchanged = (refused: IdRefusal | null): RuleTextEdit => ({
    ...ruleEdit(script, script, step),
    baseStrings: strings,
    records: new Map(),
    refused,
  });
  const rule = ruleOf(script, place.rule);
  if (place.at === 'goal') {
    if (rule.goalText === undefined) return unchanged(null);
    const copy = copiedText(strings, rule.goalText);
    if (copy.refused !== null || copy.id === rule.goalText) return unchanged(copy.refused);
    const edit = setRule(script, place.rule, { setting: 'goalText', value: copy.id });
    return { ...edit, step, baseStrings: strings, records: copy.records, refused: null };
  }
  const line = rule[place.list][place.index];
  if (line === undefined || line.op === 'raw') return unchanged(null);
  const held = TextId.safeParse(storedIn(line, place.field));
  if (!held.success) return unchanged(null);
  const copy = copiedText(strings, held.data);
  if (copy.refused !== null || copy.id === held.data) return unchanged(copy.refused);
  // The line stands in the list it was read from.
  const slot = { list: place.list, line } as SlotLine;
  const filled = filledSlot(slot, { [place.field]: copy.id }, NO_SEATS);
  const edit = setLine(script, place.rule, place.index, filled);
  return { ...edit, step, baseStrings: strings, records: copy.records, refused: null };
}
