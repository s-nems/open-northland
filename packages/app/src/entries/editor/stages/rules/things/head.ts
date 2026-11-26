import { MAX_LABEL_CHARS } from '@open-northland/data/map-format';
import type { LabelRefusal } from '@open-northland/editor/rules';
import { button, element, setHidden, setValue, write } from '../../../../../hud/dom/parts/dom.js';
import { quietTextField } from '../../../../../hud/dom/parts/text-field.js';
import { createNote } from '../../../shell/note.js';

/** What the head of a thing's form names and does. */
export interface ThingHeadDeps {
  readonly deleteLabel: string;
  /** What the note under the field says of an emptied name and of a name another one has. */
  readonly empty: string;
  readonly taken: string;
  /** Write the typed name; why the map refused it, or null. */
  readonly rename: (typed: string) => LabelRefusal | null;
  readonly delete: () => void;
  /** Where Esc in the name field leaves the keyboard. */
  readonly home: () => HTMLElement;
}

/** What the head shows of a thing: the name field's own name („Nazwa trybutu”), the thing's name, what
 *  the field shows while it has none („Trybut bez nazwy”), the number the game knows it by beside the
 *  name, if any, and the line under the head. */
export interface HeadView {
  readonly field: string;
  readonly label: string | undefined;
  readonly unnamed: string;
  readonly number: string | null;
  readonly about: string;
}

export interface ThingHead {
  readonly element: HTMLElement;
  show(view: HeadView): void;
  /** Put the keyboard in the name, its text selected for typing over. */
  focusName(): void;
}

/**
 * The head of a thing's form (UI.md "Reguły", „Miejsca”, „Grupy”, „Trybuty i sygnały”): the name field,
 * the number the game knows it by and „Usuń”, then a line on who sees the name. Enter or leaving the
 * field keeps a typed name; an emptied name and a name another of its kind has are refused with a note
 * under the field, which shows the name the map holds again; Esc puts back the name and leaves the field.
 */
export function createThingHead(deps: ThingHeadDeps): ThingHead {
  const root = element('div', 'editor-thing__top');
  const head = element('header', 'editor-thing__head');
  const name = quietTextField(element('input', 'editor-rule__name editor-thing__name'));
  name.type = 'text';
  name.maxLength = MAX_LABEL_CHARS;
  const number = element('span', 'editor-thing__slot');
  const remove = button('on-button');
  write(remove, deps.deleteLabel);
  remove.addEventListener('click', () => deps.delete());
  head.append(name, number, remove);
  const note = createNote(true);
  note.clearsOnLeaving(name);
  const about = element('p', 'editor-note editor-thing__about');
  root.append(head, note.element, about);

  let held = '';
  let restoring = false;
  /** The map's name back in the field, which then holds no typing of its own, so undo steps the editor's
   *  history again. */
  const putBack = (): void => {
    setValue(name, held);
    restoring = true;
    name.dispatchEvent(new Event('change'));
    restoring = false;
  };
  const settle = (): void => {
    if (restoring) return;
    const typed = name.value.trim();
    if (typed === '') {
      putBack();
      note.say(deps.empty);
      return;
    }
    if (typed === held || deps.rename(typed) !== 'taken') {
      setHidden(note.element, true);
      return;
    }
    putBack();
    note.say(deps.taken);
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
    show(view) {
      // A name the author is typing stays until they keep it or leave it.
      const typing = document.activeElement === name && name.value.trim() !== held;
      held = view.label ?? '';
      if (!typing) setValue(name, held);
      name.placeholder = view.unnamed;
      name.setAttribute('aria-label', view.field);
      write(number, view.number ?? '');
      setHidden(number, view.number === null);
      write(about, view.about);
    },
    focusName() {
      name.focus();
      name.select();
    },
  };
}
