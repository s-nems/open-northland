import type { Language } from '@open-northland/data';
import {
  type CounterOption,
  type CounterRef,
  OPTION_CHOICES,
  type ScriptDocument,
  type TextId,
} from '@open-northland/map-format';
import type { RecordChange } from '../../history/index.js';
import type { IdRefusal, ScopeDocuments } from '../../model/index.js';
import { writtenText } from '../../texts/records.js';
import { optionTexts, textUses } from '../../texts/uses.js';
import { type AnyCounter, listedCounters, withCounter } from './counters.js';
import type { ScriptEdit, TextScriptEdit } from './edit.js';

/** A text of an option: the record it keeps, or the words typed into it, which without an id become a
 *  record of their own. */
export type OptionText = TextId | { readonly id: TextId | undefined; readonly words: string };

const STEP = 'counterOption';

/** An option as the form leaves it. */
export interface OptionDraft {
  readonly title: OptionText;
  readonly choices: readonly { readonly value: number; readonly title: OptionText }[];
}

/** Counter `id` of the main script `script` with `option` for the player to pick its start by, null for
 *  none; its texts stay as they are. */
export function setCounterOption(
  script: ScriptDocument,
  id: CounterRef,
  option: CounterOption | null,
): ScriptEdit {
  const change = <Row extends AnyCounter>(row: Row): Row => {
    if (option === null && row.option === undefined) return row;
    const { option: _, ...plain } = row;
    // Only the option changes, so the row stays of its own shape.
    return (option === null ? plain : { ...plain, option }) as Row;
  };
  return withCounter(script, id, change, STEP);
}

/**
 * {@link setCounterOption} with the typed words of `draft` written into the texts of `scope`, the main
 * map, in `language`, null for no option; a text the option named before and nothing names after goes
 * with it. Refused, the documents as they were, once the text ids ran out.
 */
export function writeCounterOption(
  { script, texts, briefing }: ScopeDocuments,
  id: CounterRef,
  language: Language,
  draft: OptionDraft | null,
): TextScriptEdit & { readonly refused: IdRefusal | null } {
  const records = new Map<TextId, RecordChange>();
  let strings = texts;
  let refused: IdRefusal | null = null;
  const write = (text: OptionText): TextId | undefined => {
    if (typeof text === 'string') return text;
    const written = writtenText(strings, text.id, language, text.words);
    refused ??= written.refused;
    for (const [record, change] of written.records) {
      records.set(record, change);
      if (change.after !== undefined)
        strings = { ...strings, texts: { ...strings.texts, [record]: change.after } };
    }
    // An option always has its words: an emptied field keeps the text it held.
    return written.id ?? text.id;
  };
  const option = draft === null ? null : writtenOption(draft, write);
  if (refused !== null || option === undefined)
    return {
      ...withCounter(script, id, (row) => row, STEP),
      baseStrings: texts,
      records: new Map(),
      refused,
    };
  const edit = setCounterOption(script, id, option);
  const before = listedCounters(script).find((counter) => counter.id === id)?.option;
  const uses = textUses({ script: edit.script, texts, briefing });
  for (const text of before === undefined ? [] : optionTexts(before)) {
    const held = texts.texts[text];
    if (held !== undefined && !uses.has(text)) records.set(text, { before: held, after: undefined });
  }
  return { ...edit, baseStrings: texts, records, refused: null };
}

/** The option of `draft` with each text as `write` names it; undefined where one is left without. */
function writtenOption(
  draft: OptionDraft,
  write: (text: OptionText) => TextId | undefined,
): CounterOption | undefined {
  const title = write(draft.title);
  const choices = draft.choices.flatMap(({ value, title: typed }) => {
    const named = write(typed);
    return named === undefined ? [] : [{ value, title: named }];
  });
  return title === undefined || choices.length !== draft.choices.length ? undefined : { title, choices };
}

/** The option a counter starts with: titled `title`, a choice per named value where it has enough of
 *  them, else its start and the next value, titled by `proposed`. */
export function proposedOption(
  counter: AnyCounter,
  title: string,
  proposed: (number: number) => string,
): OptionDraft {
  const named = (counter.values ?? []).slice(0, OPTION_CHOICES.max);
  const rows =
    named.length >= OPTION_CHOICES.min
      ? named.map(({ value, label }) => ({ value, words: label as string }))
      : [counter.start, counter.start + 1].map((value, at) => ({ value, words: proposed(at + 1) }));
  return {
    title: { id: undefined, words: title },
    choices: rows.map(({ value, words }) => ({ value: value | 0, title: { id: undefined, words } })),
  };
}

/** How many options the main script `main` gives the player. */
export const optionCount = (main: ScriptDocument): number =>
  listedCounters(main).filter((counter) => counter.option !== undefined).length;
