import type { AssetId } from '@open-northland/data/map-format';
import { GLYPH } from '../../../../../hud/dom/icons.js';
import { button, element, setHidden, write } from '../../../../../hud/dom/parts/dom.js';
import { type DropdownChoice, dropdownControl } from '../../../../../hud/dom/parts/dropdown.js';
import { formatMessage } from '../../../../../i18n/index.js';
import { SHELL_GLYPH } from '../../../shell/glyphs.js';
import { UPLOAD_ACCEPT } from './tab.js';
import type { FileWordsContext } from './words.js';

/** The select's choice of no file. */
const NONE = 'none';

/** One picture the slot offers. */
export interface SlotChoice {
  readonly id: AssetId;
  readonly name: string;
  readonly size: string;
}

export interface FileSlotView {
  readonly choices: readonly SlotChoice[];
  readonly chosen: AssetId | null;
  /** The chosen picture's URL, or null when none is chosen or its bytes are not in the session. */
  readonly url: string | null;
  /** An upload into the slot still converts. */
  readonly converting: boolean;
  /** Why the slot's last upload was refused. */
  readonly refusals: readonly string[];
}

export interface FileSlot {
  readonly element: HTMLElement;
  show(view: FileSlotView): void;
  /** Puts the keyboard on the select. */
  focus(): void;
  /** Puts the keyboard on the refusal's „Rozumiem”. */
  focusRefusal(): void;
}

/**
 * A file slot of pictures (UI.md "File slot"): a thumbnail, a select of the map's pictures with their
 * sizes, and „Dodaj plik”, which uploads a picture and puts it in the slot in one step; while it
 * converts the thumbnail says so, and a refusal shows under the slot.
 */
export function createFileSlot(
  context: () => FileWordsContext,
  label: string,
  events: { pick(id: AssetId | null): void; upload(file: File): void; dismiss(): void },
): FileSlot {
  const { words } = context();
  const wrapper = element('div', 'editor-files__slotbox');
  const root = element('div', 'editor-files__slot');
  const thumb = element('div', 'editor-files__thumb');
  const picture = element('img', '');
  picture.alt = '';
  const none = element('span', '');
  thumb.append(picture, none);
  const select = dropdownControl<AssetId | typeof NONE>({
    label,
    className: 'on-res-select',
    entries: [{ id: NONE, label: words.slot.none }],
    active: NONE,
    onPick: (id) => events.pick(id === NONE ? null : id),
  });
  select.root.classList.add('on-res-field', 'editor-files__slotselect');
  const input = element('input', '');
  input.type = 'file';
  input.accept = UPLOAD_ACCEPT.picture;
  input.hidden = true;
  input.addEventListener('change', () => {
    const [file] = input.files ?? [];
    input.value = '';
    if (file !== undefined) events.upload(file);
  });
  const add = button('on-button', GLYPH.plus);
  const addLabel = element('span', '');
  add.append(addLabel);
  add.addEventListener('click', () => input.click());
  root.append(thumb, select.root, add, input);
  const refusal = element('div', 'editor-files__error editor-files__error--row');
  refusal.setAttribute('role', 'alert');
  const refusalList = element('ul', 'editor-files__errorlist');
  const dismiss = button('on-button');
  dismiss.addEventListener('click', () => events.dismiss());
  refusal.append(element('span', 'editor-files__errorglyph', SHELL_GLYPH.warning), refusalList, dismiss);
  wrapper.append(root, refusal);

  return {
    element: wrapper,
    show(view) {
      const current = context().words;
      const entries: DropdownChoice<AssetId | typeof NONE>[] = [
        { id: NONE, label: current.slot.none },
        ...view.choices.map((choice) => ({
          id: choice.id,
          label: formatMessage(current.slot.entry, { name: choice.name, size: choice.size }),
        })),
      ];
      select.setEntries(entries);
      select.setActive(view.chosen ?? NONE);
      if (view.url !== null && picture.getAttribute('src') !== view.url) picture.src = view.url;
      setHidden(none, view.url !== null && !view.converting);
      setHidden(picture, view.url === null || view.converting);
      write(
        none,
        view.converting
          ? current.slot.converting
          : view.chosen === null
            ? current.slot.none
            : current.slot.unavailable,
      );
      thumb.dataset.converting = String(view.converting);
      write(addLabel, current.add);
      setHidden(refusal, view.refusals.length === 0);
      refusalList.replaceChildren(
        ...view.refusals.map((text) => {
          const item = element('li', '');
          write(item, text);
          return item;
        }),
      );
      write(dismiss, current.dismiss);
    },
    focus: () => select.button.focus(),
    focusRefusal: () => dismiss.focus(),
  };
}
