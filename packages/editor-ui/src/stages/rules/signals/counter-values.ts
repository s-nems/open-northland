import { type AnyCounter, type Bounds, labelTaken } from '@open-northland/editor/rules';
import { formatMessage } from '@open-northland/i18n';
import { type CounterValueName, MAX_LABEL_CHARS, MAX_LIST_ENTRIES } from '@open-northland/map-format';
import { button, element, setDisabled, setHidden, write } from '@open-northland/ui/parts/dom';
import { KEY_ATTRIBUTE } from '../../../controls/control-key.js';
import { createNote } from '../../../controls/note.js';
import type { EditorMessages } from '../../../i18n/index.js';
import { type Control, numberControl, removeButton, textControl } from '../form/fields.js';
import { typedTexts } from '../form/parts.js';
import { explanationOf, sectionHead } from '../things/section.js';

export interface CounterValuesDeps {
  readonly words: EditorMessages['rules'];
  /** The values a counter takes. */
  readonly bounds: Bounds;
  /** Write `values` as the named values of the counter shown. */
  readonly write: (values: readonly CounterValueName[]) => void;
}

export interface CounterValues {
  readonly element: HTMLElement;
  show(counter: AnyCounter): void;
}

const NO_VALUES: readonly CounterValueName[] = [];
const keyOf = (part: 'value' | 'label' | 'delete', at: number): string => `counter.values.${at}.${part}`;

/**
 * „Nazwane wartości” of a counter: a row per value with its number and its name, which a rule's slot
 * then offers by name, and a cross that takes the name off; a button beside the title names the next value.
 */
export function createCounterValues(deps: CounterValuesDeps): CounterValues {
  const own = deps.words.signals.counterValues;
  const root = element('section', 'editor-thing__waits');
  const list = element('div', 'editor-thing__rows');
  const note = createNote();
  const add = button('on-button');
  write(add, own.add);
  root.append(
    sectionHead(own.title, explanationOf(deps.words, own.title, own.lead), add),
    list,
    note.element,
  );
  note.clearsOnLeaving(root);

  let held: readonly CounterValueName[] = NO_VALUES;
  /** One row per place of the list, made once, so a confirmed field keeps the keyboard. */
  const rows: { readonly element: HTMLElement; readonly controls: readonly Control<CounterValueName>[] }[] =
    [];
  const change = (at: number, next: CounterValueName): void =>
    deps.write(held.map((each, index) => (index === at ? next : each)));
  /** Show again what the map holds, after a refused entry. */
  const restore = (at: number): void => {
    const entry = held[at];
    if (entry !== undefined) for (const control of rows[at]?.controls ?? []) control.show(entry, true);
  };

  function makeRow(at: number) {
    const value = numberControl<CounterValueName>({
      key: keyOf('value', at),
      label: own.value,
      read: (entry) => entry.value,
      bounds: () => deps.bounds,
      tip: deps.words.slots.typed.whole,
      note,
      texts: typedTexts(deps.words.form, 'number'),
      write(typed) {
        const entry = held[at];
        if (entry === undefined) return;
        if (held.some((each, index) => index !== at && each.value === typed)) {
          note.say(formatMessage(own.valueTaken, { value: typed }));
          restore(at);
        } else change(at, { ...entry, value: typed });
      },
    });
    const label = textControl<CounterValueName>({
      key: keyOf('label', at),
      label: own.name,
      read: (entry) => ({ text: entry.label, fallback: '' }),
      open: () => true,
      waits: '',
      note,
      emptied: null,
      longest: MAX_LABEL_CHARS,
      write(text) {
        const entry = held[at];
        const name = text.trim();
        if (entry === undefined) return;
        const others = held.filter((_, index) => index !== at).map((each) => ({ id: '', label: each.label }));
        const refused =
          name === '' ? deps.words.things.nameEmpty : labelTaken(others, name) ? own.nameTaken : null;
        if (refused === null) change(at, { ...entry, label: name });
        else {
          note.say(refused);
          restore(at);
        }
      },
    });
    const remove = removeButton(own.remove, keyOf('delete', at));
    remove.addEventListener('click', () => {
      deps.write(held.filter((_, index) => index !== at));
      const next = rows[Math.min(at, held.length - 1)]?.element.querySelector<HTMLElement>('button');
      (next ?? add).focus();
    });
    const row = element('div', 'editor-form__line');
    row.append(value.element, label.element, remove);
    list.append(row);
    return { element: row, controls: [value, label] };
  }

  add.addEventListener('click', () => {
    const value = held.length === 0 ? 0 : Math.max(...held.map((each) => each.value)) + 1;
    if (value > deps.bounds.max) return;
    let number = held.length + 1;
    const proposed = () => formatMessage(own.proposed, { number });
    while (held.some((each) => each.label === proposed())) number += 1;
    const at = held.length;
    deps.write([...held, { value, label: proposed() }]);
    const name = rows[at]?.element.querySelector<HTMLInputElement>(
      `[${KEY_ATTRIBUTE}="${keyOf('label', at)}"]`,
    );
    name?.focus();
    name?.select();
  });

  return {
    element: root,
    show(counter) {
      held = counter.values ?? NO_VALUES;
      while (rows.length < held.length) rows.push(makeRow(rows.length));
      for (const [at, row] of rows.entries()) {
        const entry = held[at];
        setHidden(row.element, entry === undefined);
        if (entry !== undefined) for (const control of row.controls) control.show(entry, true);
      }
      setHidden(list, held.length === 0);
      setDisabled(add, held.length >= MAX_LIST_ENTRIES);
    },
  };
}
