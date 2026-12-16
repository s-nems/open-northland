import { type AnyCounter, isSharedCounter } from '@open-northland/editor/rules';
import { formatMessage } from '@open-northland/i18n';
import { type CounterRef, idNumber } from '@open-northland/map-format';
import type { EditorMessages } from '../i18n/index.js';
import { shownLabel } from './names.js';

/** A counter as a list offers it: its name, and its number, said to be shared where every map has it. */
export interface CounterChoice {
  readonly id: CounterRef;
  readonly label: string;
  readonly detail: string;
}

type CounterWords = Pick<EditorMessages['rules']['slots'], 'counterUnnamed' | 'slot' | 'sharedSlot'>;

/** The number of counter `id` as a list shows it under its name. */
export const counterNumber = (id: CounterRef, words: CounterWords): string =>
  formatMessage(isSharedCounter(id) ? words.sharedSlot : words.slot, { slot: idNumber(id) });

export const counterChoices = (
  counters: readonly AnyCounter[],
  words: CounterWords,
): readonly CounterChoice[] =>
  counters.map(({ id, label }) => ({
    id,
    label: shownLabel(label) ?? words.counterUnnamed,
    detail: counterNumber(id, words),
  }));
