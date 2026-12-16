import { type AnyCounter, type Bounds, type OptionDraft, proposedOption } from '@open-northland/editor/rules';
import { formatMessage } from '@open-northland/i18n';
import {
  type CounterOption,
  MAX_MAP_OPTIONS,
  MAX_TEXT_CHARS,
  OPTION_CHOICES,
  type TextId,
} from '@open-northland/map-format';
import { button, element, setDisabled, setHidden, write } from '@open-northland/ui/parts/dom';
import { KEY_ATTRIBUTE } from '../../../controls/control-key.js';
import { createNote, noteLine } from '../../../controls/note.js';
import type { EditorMessages } from '../../../i18n/index.js';
import { shownLabel } from '../../../reading/names.js';
import { type Control, numberControl, textControl } from '../form/fields.js';
import { typedTexts } from '../form/parts.js';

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
const keyOf = (part: 'value' | 'label' | 'delete', at: number): string => `counter.option.${at}.${part}`;

/**
 * „Wybór przed grą” of a counter: a button that lets the player pick its start in the menu, then the
 * title the menu shows and a row per choice, its value and its name, in the map's language.
 */
export function createCounterOption(deps: CounterOptionDeps): {
  readonly element: HTMLElement;
  show(counter: AnyCounter): void;
} {
  const own = deps.words.signals.counterOption;
  const root = element('section', 'editor-thing__waits');
  const heading = element('h4', 'on-section');
  write(heading, own.title);
  const note = createNote();
  note.clearsOnLeaving(root);
  const give = button('on-button');
  write(give, own.give);
  const full = noteLine(formatMessage(own.full, { max: MAX_MAP_OPTIONS }));
  const body = element('div', 'editor-form__rows');
  const list = element('div', 'editor-form__rows');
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
  body.append(titleRow, list, add, noteLine(own.opens), take);
  root.append(heading, noteLine(own.lead), give, full, body, note.element);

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
        if (held?.choices.some((each, index) => index !== at && each.value === typed))
          refuse(formatMessage(own.valueTaken, { value: typed }));
        else change(at, { ...choice, value: typed });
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
    const remove = button('on-button');
    write(remove, own.remove);
    remove.setAttribute(KEY_ATTRIBUTE, keyOf('delete', at));
    remove.addEventListener('click', () => {
      if (held === undefined || held.choices.length <= OPTION_CHOICES.min) return;
      deps.write({ ...held, choices: held.choices.filter((_, index) => index !== at) });
      add.focus();
    });
    const row = element('div', 'editor-form__line');
    row.append(value.element, label.element, remove);
    list.append(row);
    return {
      element: row,
      controls: [
        value,
        label,
        // An option of one choice is none.
        {
          element: remove,
          show: () => setDisabled(remove, (held?.choices.length ?? 0) <= OPTION_CHOICES.min),
        },
      ],
    };
  }

  const proposed = (number: number): string => formatMessage(own.proposedChoice, { number });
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
    if (held === undefined) return;
    const value = Math.max(...held.choices.map((each) => each.value)) + 1;
    if (value > deps.bounds.max) return;
    const at = held.choices.length;
    deps.write({
      ...held,
      choices: [...held.choices, { value, title: { id: undefined, words: proposed(at + 1) } }],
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
      setDisabled(add, (held?.choices.length ?? 0) >= OPTION_CHOICES.max);
      paint();
    },
  };
}
