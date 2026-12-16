import { element, write } from '@open-northland/ui/parts/dom';
import { type DropdownChoice, dropdownControl } from '@open-northland/ui/parts/dropdown';
import { type GoodIconPainter, goodIconMarkup } from '@open-northland/ui/parts/good-slot';
import { KEY_ATTRIBUTE } from '../controls/control-key.js';
import { createNote } from '../controls/note.js';

/** A good's icon before its name in a list, in design px. An editor design value. */
const GOOD_ICON_PX = 22;

/** A thing a list's „Dodaj …” offers: its slug and its name, with the slug as a detail where another
 *  thing of the list has the same name. */
export interface ListChoice {
  readonly slug: string;
  readonly name: string;
  readonly detail?: string;
}

/** A list's row: the thing's name, a good's after its icon painted by `goodIcons`, and its control. */
export function listRow(
  name: string,
  control: HTMLElement,
  good?: { readonly slug: string; readonly goodIcons: GoodIconPainter },
): HTMLElement {
  const item = element('li', 'editor-players__item');
  const text = element('span', 'editor-players__paper');
  if (good !== undefined) {
    text.innerHTML = goodIconMarkup(GOOD_ICON_PX);
    const frame = text.querySelector<HTMLElement>('.on-good__frame');
    if (frame !== null) good.goodIcons(frame, good.slug, GOOD_ICON_PX);
  }
  text.append(name);
  item.append(text, control);
  return item;
}

/** A list's head: its title, and „Dodaj …” beside it. */
export function listHead(title: HTMLElement, adder: HTMLElement): HTMLElement {
  const head = element('div', 'editor-players__listhead');
  head.append(title, adder);
  return head;
}

/** „Dodaj …”: a select of what the list has not, which adds the picked one, a good after its icon where
 *  `goodIcons` is given; its refusal said beside it. Its button takes key `key`. */
export function listAdder(
  key: string,
  placeholder: string,
  choices: readonly ListChoice[],
  disabled: boolean,
  add: (slug: string) => string | null,
  goodIcons?: GoodIconPainter,
): HTMLElement {
  const note = createNote();
  const lead: DropdownChoice<string> = { id: '', label: placeholder, disabled: true };
  // The choices, a row and a good's icon each, are listed as the list first opens: a panel draws its
  // lists anew on every change, and most are never opened.
  let listed = false;
  const pick = dropdownControl<string>({
    label: placeholder,
    className: 'on-res-select',
    entries: [lead],
    active: '',
    ...(goodIcons === undefined ? {} : { icons: goodIcons }),
    beforeOpen() {
      if (listed) return;
      listed = true;
      pick.setEntries([
        lead,
        ...choices.map((choice) => ({
          id: choice.slug,
          label: choice.name,
          ...(choice.detail === undefined ? {} : { detail: choice.detail }),
          ...(goodIcons === undefined ? {} : { goodId: choice.slug }),
        })),
      ]);
    },
    onPick(slug) {
      if (slug === '') return;
      const refused = add(slug);
      if (refused !== null) note.say(refused);
      pick.setActive('');
    },
  });
  pick.button.setAttribute(KEY_ATTRIBUTE, key);
  pick.setDisabled(disabled || choices.length === 0);
  const field = element('span', 'on-res-field editor-players__select editor-players__adder');
  field.append(pick.root);
  const holder = element('div', 'editor-players__adding');
  holder.append(field, note.element);
  note.clearsOnLeaving(holder);
  return holder;
}

/** A part's title, with how many it holds after it where `count` is given. */
export function countedLabel(text: string, count?: number): HTMLElement {
  const title = element('h4', 'editor-players__label');
  write(title, text);
  if (count === undefined) return title;
  const counted = element('span', 'editor-players__count');
  write(counted, String(count));
  title.append(' ', counted);
  return title;
}
