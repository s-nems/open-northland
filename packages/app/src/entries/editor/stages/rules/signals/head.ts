import { MAX_LABEL_CHARS } from '@open-northland/data/map-format';
import type { LabelRefusal } from '@open-northland/editor/rules';
import { button, element, setTip, setValue, write } from '../../../../../hud/dom/parts/dom.js';
import { quietTextField } from '../../../../../hud/dom/parts/text-field.js';
import { formatMessage } from '../../../../../i18n/index.js';
import { createNote } from '../addons/fields.js';

/** What the head of a tribute's or a signal's form names and does. */
export interface ThingHeadDeps {
  /** The name field's own name: „Nazwa trybutu”. */
  readonly label: string;
  readonly nameTip: string;
  /** What the field shows while the thing has no name: „Trybut bez nazwy”. */
  readonly unnamed: string;
  /** „nr {slot}”, and what the number is. */
  readonly slotWords: string;
  readonly slotTip: string;
  readonly deleteLabel: string;
  /** What the note beside the field says of a name another one has. */
  readonly taken: string;
  /** Write the typed name; why the map refused it, or null. */
  readonly rename: (typed: string) => LabelRefusal | null;
  readonly delete: () => void;
  /** Where Esc in the name field leaves the keyboard. */
  readonly home: () => HTMLElement;
}

/** A tribute or a signal as its head shows it. */
export interface HeadedThing {
  readonly label?: string | undefined;
  readonly slot: number;
}

export interface ThingHead {
  readonly element: HTMLElement;
  show(thing: HeadedThing): void;
  /** Put the keyboard in the name, its text selected for typing over. */
  focusName(): void;
}

/**
 * The head of a tribute's or a signal's form (UI.md "Reguły", „Trybuty i sygnały”): the name field, the
 * number the game knows it by and „Usuń”. Enter or leaving the field keeps a typed name, an empty one
 * keeps the name it had, and a name another of its kind has is refused with a note under the field,
 * which shows the name the map holds again; Esc puts back the name and leaves the field.
 */
export function createThingHead(deps: ThingHeadDeps): ThingHead {
  const root = element('div', 'editor-thing__top');
  const head = element('header', 'editor-thing__head');
  const name = quietTextField(element('input', 'editor-rule__name editor-thing__name'));
  name.type = 'text';
  name.maxLength = MAX_LABEL_CHARS;
  name.setAttribute('aria-label', deps.label);
  setTip(name, deps.nameTip);
  name.placeholder = deps.unnamed;
  const slot = element('span', 'editor-thing__slot');
  setTip(slot, deps.slotTip);
  const remove = button('on-button');
  write(remove, deps.deleteLabel);
  remove.addEventListener('click', () => deps.delete());
  head.append(name, slot, remove);
  const note = createNote();
  note.clearsOnLeaving(name);
  root.append(head, note.element);

  let held = '';
  const settle = (): void => {
    const typed = name.value.trim();
    if (typed === '' || typed === held) {
      setValue(name, held);
      return;
    }
    if (deps.rename(typed) === 'taken') {
      setValue(name, held);
      note.say(deps.taken);
    }
  };
  name.addEventListener('change', settle);
  name.addEventListener('keydown', (event) => {
    // An input method's Enter takes its candidate, not the name.
    if (event.isComposing) return;
    if (event.key === 'Enter') settle();
    if (event.key !== 'Escape') return;
    setValue(name, held);
    deps.home().focus({ preventScroll: true });
  });

  return {
    element: root,
    show(thing) {
      // A name the author is typing stays until they keep it or leave it.
      const typing = document.activeElement === name && name.value.trim() !== held;
      held = thing.label ?? '';
      if (!typing) setValue(name, held);
      write(slot, formatMessage(deps.slotWords, { slot: thing.slot }));
    },
    focusName() {
      name.focus();
      name.select();
    },
  };
}
