import type { LabelRefusal } from '@open-northland/editor/rules';
import { MAX_LABEL_CHARS } from '@open-northland/map-format';
import { button, element, setHidden, setTip, write } from '@open-northland/ui/parts/dom';
import { createSwitch } from '@open-northland/ui/parts/switch';
import { quietTextField } from '@open-northland/ui/parts/text-field';
import { createExplanation } from '../../../controls/explanation.js';
import { createNote } from '../../../controls/note.js';
import { showStored, writeStored } from '../../../controls/stored-text.js';

/** The focus key of the switch that gives each player one of a thing. */
export const PER_SEAT_KEY = 'thing.perSeat';

/** What the head of a thing's form names and does. */
export interface ThingHeadDeps {
  readonly deleteLabel: string;
  /** What the note under the field says of an emptied name and of a name another one has. */
  readonly empty: string;
  readonly taken: string;
  /** Write the typed name; why the map refused it, or null. */
  readonly rename: (typed: string) => LabelRefusal | null;
  readonly delete: () => void;
  /** The name of the „?” that explains the thing. */
  readonly explain: string;
  /** Where Esc in the name field leaves the keyboard. */
  readonly home: () => HTMLElement;
  /** The switch that gives each player one of the thing, for a kind of thing that may be so. */
  readonly perSeat?: {
    readonly label: string;
    readonly tip: string;
    readonly set: (on: boolean) => void;
  };
}

/** What the head shows of a thing: the name field's own name („Nazwa trybutu”), the thing's name, what
 *  the field shows while it has none („Trybut bez nazwy”), the number the game knows it by beside the
 *  name, if any, and what its „?” explains. */
export interface HeadView {
  readonly field: string;
  readonly label: string | undefined;
  readonly unnamed: string;
  readonly number: string | null;
  readonly about: readonly string[];
  /** Whether each player has one of the thing; absent for a thing that is always one, and `refused`
   *  says why this one stays one. */
  readonly perSeat?: { readonly on: boolean; readonly refused?: string };
}

export interface ThingHead {
  readonly element: HTMLElement;
  show(view: HeadView): void;
  /** Put the keyboard in the name, its text selected for typing over. */
  focusName(): void;
}

/**
 * The head of a thing's form: the name field, the number the game knows it by, the „?” on what it is
 * and who sees its name, and „Usuń”. Enter or leaving the field keeps a typed name; an emptied name and a name another
 * of its kind has are refused with a note under the field, which shows the name the map holds again; Esc
 * puts back the name and leaves the field.
 */
export function createThingHead(deps: ThingHeadDeps): ThingHead {
  const root = element('div', 'editor-thing__top');
  const head = element('header', 'editor-thing__head');
  const name = quietTextField(element('input', 'editor-textfield editor-rule__name editor-thing__name'));
  name.type = 'text';
  name.maxLength = MAX_LABEL_CHARS;
  const number = element('span', 'editor-thing__slot');
  const remove = button('on-button');
  write(remove, deps.deleteLabel);
  remove.addEventListener('click', () => deps.delete());
  const about = createExplanation(deps.explain);
  head.append(name, number, about.button, remove);
  const note = createNote(true);
  note.clearsOnLeaving(name);
  root.append(head, note.element, about.text);
  const each = deps.perSeat;
  const perSeat = each === undefined ? null : createSwitch(each.label, each.tip, each.set);
  const perSeatRow = element('label', 'editor-rule__switch');
  if (each !== undefined && perSeat !== null) {
    const text = element('span', '');
    write(text, each.label);
    perSeat.element.dataset.focus = PER_SEAT_KEY;
    perSeatRow.append(text, perSeat.element);
    root.append(perSeatRow);
  }

  let held = '';
  const settle = (): void => {
    const typed = name.value.trim();
    if (typed === '') {
      writeStored(name, held);
      note.say(deps.empty);
      return;
    }
    if (typed === held || deps.rename(typed) !== 'taken') {
      writeStored(name, typed);
      setHidden(note.element, true);
      return;
    }
    writeStored(name, held);
    note.say(deps.taken);
  };
  name.addEventListener('change', settle);
  name.addEventListener('keydown', (event) => {
    // An input method's Enter takes its candidate, not the name.
    if (event.isComposing) return;
    if (event.key === 'Enter') settle();
    if (event.key !== 'Escape') return;
    writeStored(name, held);
    deps.home().focus({ preventScroll: true });
  });

  return {
    element: root,
    show(view) {
      held = view.label ?? '';
      showStored(name, held);
      name.placeholder = view.unnamed;
      name.setAttribute('aria-label', view.field);
      write(number, view.number ?? '');
      setHidden(number, view.number === null);
      about.say(view.about);
      setHidden(perSeatRow, view.perSeat === undefined);
      if (each !== undefined && view.perSeat !== undefined) {
        perSeat?.update(view.perSeat.on, view.perSeat.refused === undefined);
        setTip(perSeatRow, view.perSeat.refused ?? each.tip);
      }
    },
    focusName() {
      name.focus();
      name.select();
    },
  };
}
