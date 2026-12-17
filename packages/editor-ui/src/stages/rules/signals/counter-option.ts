import { MAX_MAP_OPTIONS, OPTION_CHOICES } from '@open-northland/data';
import { type AnyCounter, type Bounds, type OptionDraft, proposedOption } from '@open-northland/editor/rules';
import { formatMessage } from '@open-northland/i18n';
import {
  type CounterOption,
  type CounterValueName,
  MAX_TEXT_CHARS,
  type TextId,
} from '@open-northland/map-format';
import { button, element, setDisabled, setHidden, setTip, write } from '@open-northland/ui/parts/dom';
import { KEY_ATTRIBUTE } from '../../../controls/control-key.js';
import { createNote, noteLine } from '../../../controls/note.js';
import type { EditorMessages } from '../../../i18n/index.js';
import { shownLabel } from '../../../reading/names.js';
import { type Control, numberControl, removeButton, selectControl, textControl } from '../form/fields.js';
import { typedTexts } from '../form/parts.js';
import { explanationOf, sectionHead } from '../things/section.js';

export interface CounterOptionDeps {
  readonly words: EditorMessages['rules'];
  /** The values a counter takes. */
  readonly bounds: Bounds;
  /** The text `id` in the map's language; empty where it has none. */
  readonly text: (id: TextId) => string;
  /** Whether the map shown is the main one, which alone gives the player a choice. */
  readonly offered: boolean;
  /** How many counters of the map have an option. */
  readonly count: () => number;
  /** Write `option` as the option of the counter shown, null for none. */
  readonly write: (option: OptionDraft | null) => void;
}

type Choice = CounterOption['choices'][number];
const TITLE_KEY = 'counter.option.title';
const keyOf = (part: 'value' | 'named' | 'label' | 'delete', at: number): string =>
  `counter.option.${at}.${part}`;

/**
 * „Wybór przed grą” of a counter: a button that lets the player pick its start in the menu, then the
 * title the menu shows and a row per choice, its value, picked by name where the counter's values have
 * names, and its title, in the map's language.
 */
export function createCounterOption(deps: CounterOptionDeps): {
  readonly element: HTMLElement;
  show(counter: AnyCounter): void;
} {
  const own = deps.words.signals.counterOption;
  const root = element('section', 'editor-thing__waits');
  const note = createNote();
  note.clearsOnLeaving(root);
  const give = button('on-button');
  write(give, own.give);
  const full = noteLine(formatMessage(own.full, { max: MAX_MAP_OPTIONS }));
  const body = element('div', 'editor-thing__rows');
  const list = element('div', 'editor-thing__rows');
  const add = button('on-button');
  write(add, own.add);
  const take = button('on-button');
  write(take, own.take);

  let shown: AnyCounter | null = null;
  let held: CounterOption | undefined;
  const rows: { readonly element: HTMLElement; readonly controls: readonly Control<Choice>[] }[] = [];

  const title = textControl<CounterOption>({
    key: TITLE_KEY,
    label: own.name,
    read: (option) => ({ text: deps.text(option.title), fallback: '' }),
    open: () => true,
    waits: '',
    note,
    emptied: null,
    longest: MAX_TEXT_CHARS,
    write(typed) {
      if (held === undefined) return;
      if (typed.trim() === '') refuse(deps.words.things.nameEmpty);
      else deps.write({ ...held, title: { id: held.title, words: typed } });
    },
  });
  const titleRow = element('label', 'editor-form__line');
  const titleName = element('span', '');
  write(titleName, own.name);
  titleRow.append(titleName, title.element);
  body.append(titleRow, list, add);
  const head = sectionHead(own.title, explanationOf(deps.words, own.title, own.lead, own.opens), give, take);
  root.append(head, full, body, note.element);

  function paint(): void {
    if (held === undefined) return;
    title.show(held, true);
    while (rows.length < held.choices.length) rows.push(makeRow(rows.length));
    for (const [at, row] of rows.entries()) {
      const choice = held.choices[at];
      setHidden(row.element, choice === undefined);
      if (choice !== undefined) for (const control of row.controls) control.show(choice, true);
    }
  }
  /** The named values the rows pick from: none while they are too few to choose between. */
  const named = (): readonly CounterValueName[] => {
    const values = shown?.values ?? [];
    return values.length < OPTION_CHOICES.min ? [] : values;
  };
  const nameOf = (value: number): string | undefined => named().find((each) => each.value === value)?.label;
  const proposed = (number: number): string => formatMessage(own.proposedChoice, { number });
  /** Whether a choice other than the `at`-th starts the counter at `value`. */
  const taken = (value: number, at: number): boolean =>
    held?.choices.some((each, index) => index !== at && each.value === value) ?? false;
  /** The choice „Dodaj możliwość” adds: the first named value without one, else, for a counter without
   *  names, the next number; undefined where none is left. */
  function nextChoice(): { readonly value: number; readonly words: string } | undefined {
    if (held === undefined || held.choices.length >= OPTION_CHOICES.max) return undefined;
    const at = held.choices.length;
    if (named().length > 0) {
      const free = named().find((each) => !taken(each.value, at));
      return free === undefined ? undefined : { value: free.value, words: free.label };
    }
    const value = Math.max(...held.choices.map((each) => each.value)) + 1;
    return value > deps.bounds.max ? undefined : { value, words: proposed(at + 1) };
  }
  /** Say why an entry was refused and show again what the map holds. */
  function refuse(why: string): void {
    note.say(why);
    paint();
  }
  const change = (at: number, next: OptionDraft['choices'][number]): void => {
    if (held !== undefined)
      deps.write({ ...held, choices: held.choices.map((each, index) => (index === at ? next : each)) });
  };

  function makeRow(at: number) {
    const value = numberControl<Choice>({
      key: keyOf('value', at),
      label: own.value,
      read: (choice) => choice.value,
      bounds: () => deps.bounds,
      tip: deps.words.slots.typed.whole,
      note,
      texts: typedTexts(deps.words.form, 'number'),
      write(typed) {
        const choice = held?.choices[at];
        if (choice === undefined) return;
        if (taken(typed, at)) refuse(formatMessage(own.valueTaken, { value: typed }));
        else change(at, { ...choice, value: typed });
      },
    });
    const picked = selectControl<Choice>({
      key: keyOf('named', at),
      label: own.value,
      read: (choice) => String(choice.value),
      choices: () =>
        named().map((each) => ({ id: String(each.value), label: each.label, detail: String(each.value) })),
      write(id) {
        const choice = held?.choices[at];
        const next = named().find((each) => String(each.value) === id);
        if (held === undefined || choice === undefined || next === undefined) return;
        if (next.value === choice.value) return;
        const other = held.choices.findIndex((each) => each.value === next.value);
        const there = held.choices[other];
        if (there !== undefined) {
          // A value another choice has already: the two change places, each with its title.
          const places = { [at]: there, [other]: choice };
          deps.write({ ...held, choices: held.choices.map((each, index) => places[index] ?? each) });
          return;
        }
        // A title the author left as proposed follows the value.
        const was = nameOf(choice.value) ?? proposed(at + 1);
        const title = deps.text(choice.title) === was ? { id: undefined, words: next.label } : choice.title;
        change(at, { value: next.value, title });
      },
    });
    const label = textControl<Choice>({
      key: keyOf('label', at),
      label: own.choice,
      read: (choice) => ({ text: deps.text(choice.title), fallback: '' }),
      open: () => true,
      waits: '',
      note,
      emptied: null,
      longest: MAX_TEXT_CHARS,
      write(typed) {
        const choice = held?.choices[at];
        if (choice === undefined) return;
        if (typed.trim() === '') refuse(deps.words.things.nameEmpty);
        else change(at, { ...choice, title: { id: choice.title, words: typed } });
      },
    });
    const remove = removeButton(own.remove, keyOf('delete', at));
    remove.addEventListener('click', () => {
      if (held === undefined || held.choices.length <= OPTION_CHOICES.min) return;
      deps.write({ ...held, choices: held.choices.filter((_, index) => index !== at) });
      add.focus();
    });
    const row = element('div', 'editor-form__line');
    row.append(value.element, picked.element, label.element, remove);
    list.append(row);
    return {
      element: row,
      controls: [
        value,
        picked,
        {
          element: row,
          // A counter whose values have names offers them in place of a number to type.
          show: () => {
            setHidden(value.element, named().length > 0);
            setHidden(picked.element, named().length === 0);
          },
        },
        label,
        // An option of one choice is none.
        {
          element: remove,
          show: () => setDisabled(remove, (held?.choices.length ?? 0) <= OPTION_CHOICES.min),
        },
      ],
    };
  }

  give.addEventListener('click', () => {
    if (shown === null) return;
    deps.write(proposedOption(shown, shownLabel(shown.label) ?? own.proposedTitle, proposed));
    title.element.focus();
  });
  take.addEventListener('click', () => {
    deps.write(null);
    give.focus();
  });
  add.addEventListener('click', () => {
    const next = nextChoice();
    if (held === undefined || next === undefined) return;
    const at = held.choices.length;
    deps.write({
      ...held,
      choices: [...held.choices, { value: next.value, title: { id: undefined, words: next.words } }],
    });
    rows[at]?.element.querySelector<HTMLInputElement>(`[${KEY_ATTRIBUTE}="${keyOf('label', at)}"]`)?.focus();
  });

  return {
    element: root,
    show(counter) {
      shown = counter;
      held = counter.option;
      setHidden(root, !deps.offered);
      setHidden(body, held === undefined);
      const spent = held === undefined && deps.count() >= MAX_MAP_OPTIONS;
      setHidden(give, held !== undefined || spent);
      setHidden(full, !spent);
      setHidden(take, held === undefined);
      setDisabled(add, nextChoice() === undefined);
      const short = held !== undefined && held.choices.length < OPTION_CHOICES.max;
      setTip(add, short && nextChoice() === undefined ? own.allNamed : '');
      paint();
    },
  };
}
