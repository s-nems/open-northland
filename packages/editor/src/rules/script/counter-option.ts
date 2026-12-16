import type { Language } from '@open-northland/data';
import {
  type CounterOption,
  type CounterRef,
  OPTION_CHOICES,
  type ScriptDocument,
  type TextId,
  type TextsDocument,
} from '@open-northland/map-format';
import type { RecordChange } from '../../history/index.js';
import type { IdRefusal } from '../../model/index.js';
import { writtenText } from '../../texts/records.js';
import { type AnyCounter, listedCounters, withCounter } from './counters.js';
import type { ScriptEdit, TextScriptEdit } from './edit.js';

/** A text of an option: the record it keeps, or the words typed into it, which without an id become a
 *  record of their own. */
export type OptionText = TextId | { readonly id: TextId | undefined; readonly words: string };

/** An option as the form leaves it. */
export interface OptionDraft {
  readonly title: OptionText;
  readonly choices: readonly { readonly value: number; readonly title: OptionText }[];
}

/** Counter `id` of the main script `script` with `option` for the player to pick its start by, null for
 *  none; the texts a dropped option named stay for the Texts stage to list as unused. */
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
  return withCounter(script, id, change, 'counterOption');
}

/** {@link setCounterOption} with the typed words of `draft` written into the map's texts in `language`.
 *  Refused, the documents as they were, once the text ids ran out. */
export function writeCounterOption(
  script: ScriptDocument,
  texts: TextsDocument,
  id: CounterRef,
  language: Language,
  draft: OptionDraft,
): TextScriptEdit & { readonly refused: IdRefusal | null } {
  const records = new Map<TextId, RecordChange>();
  let strings = texts;
  let refused: IdRefusal | null = null;
  const write = (text: OptionText, kept: TextId | undefined): TextId | undefined => {
    if (typeof text === 'string') return text;
    const written = writtenText(strings, text.id, language, text.words);
    refused ??= written.refused;
    for (const [record, change] of written.records) {
      records.set(record, change);
      if (change.after !== undefined)
        strings = { ...strings, texts: { ...strings.texts, [record]: change.after } };
    }
    // An option always has its words: an emptied field keeps the text it held.
    return written.id ?? text.id ?? kept;
  };
  const title = write(draft.title, undefined);
  const choices = draft.choices.flatMap((choice) => {
    const named = write(choice.title, title);
    return named === undefined ? [] : [{ value: choice.value, title: named }];
  });
  if (refused !== null || title === undefined || choices.length !== draft.choices.length) {
    const unchanged = withCounter(script, id, (row) => row, 'counterOption');
    return { ...unchanged, baseStrings: texts, records: new Map(), refused };
  }
  return { ...setCounterOption(script, id, { title, choices }), baseStrings: texts, records, refused: null };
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
