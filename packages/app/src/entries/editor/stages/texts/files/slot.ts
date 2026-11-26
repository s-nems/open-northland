import type { AssetId } from '@open-northland/data/map-format';
import { GLYPH } from '../../../../../hud/dom/icons.js';
import {
  button,
  element,
  isDisabled,
  setDisabled,
  setHidden,
  setTip,
  write,
} from '../../../../../hud/dom/parts/dom.js';
import { type DropdownChoice, dropdownControl } from '../../../../../hud/dom/parts/dropdown.js';
import { formatMessage } from '../../../../../i18n/index.js';
import { createFlash } from '../../../shell/flash.js';
import { SHELL_GLYPH } from '../../../shell/glyphs.js';
import { UPLOAD_ACCEPT } from './tab.js';
import type { FileWordsContext } from './words.js';

/** The select's choice of no file. */
const NONE = 'none';

/** What a slot holds: a picture, or a recording, which its one control plays, pauses and resumes
 *  through `toggle` as the mission book's narration row does. */
export type SlotSpec =
  | { readonly kind: 'picture' }
  | { readonly kind: 'recording'; readonly toggle: (id: AssetId) => void };

/** One file the slot offers. */
export interface SlotChoice {
  readonly id: AssetId;
  readonly name: string;
  readonly size: string;
}

export interface FileSlotView {
  readonly choices: readonly SlotChoice[];
  readonly chosen: AssetId | null;
  /** The chosen file's URL, or null when none is chosen or its bytes are not in the session. */
  readonly url: string | null;
  /** An upload into the slot still converts. */
  readonly converting: boolean;
  /** Why the slot's last upload was refused. */
  readonly refusals: readonly string[];
  /** The chosen recording sounds now. */
  readonly playing: boolean;
}

export interface FileSlotEvents {
  pick(id: AssetId | null): void;
  upload(file: File): void;
  dismiss(): void;
}

export interface FileSlot {
  readonly element: HTMLElement;
  show(view: FileSlotView): void;
  /** Puts the keyboard on the select. */
  focus(): void;
  /** Puts the keyboard on the select from afar, outlining the slot for a moment. */
  land(): void;
  /** Puts the keyboard on the refusal's „Rozumiem”. */
  focusRefusal(): void;
}

/**
 * A file slot (UI.md "File slot"): a thumbnail, or a sound glyph for a recording, a select of the map's
 * files of its kind with their sizes, „Odtwórz” and „Pauza” for a chosen recording, and „Dodaj plik”,
 * which uploads a file and puts it in the slot in one step; while it converts the thumbnail says so,
 * and a refusal shows under the slot.
 */
export function createFileSlot(
  context: () => FileWordsContext,
  spec: SlotSpec,
  label: string,
  events: FileSlotEvents,
): FileSlot {
  const { words } = context();
  const { kind } = spec;
  const noFile = () => (kind === 'picture' ? context().words.slot.none : context().words.slot.noRecording);
  const wrapper = element('div', 'editor-files__slotbox');
  const root = element('div', 'editor-files__slot');
  root.dataset.kind = kind;
  const thumb = element('div', 'editor-files__thumb');
  const picture = element('img', '');
  picture.alt = '';
  const glyph = element('span', 'editor-files__thumbglyph', SHELL_GLYPH.sound);
  const none = element('span', '');
  thumb.append(kind === 'picture' ? picture : glyph, none);
  const select = dropdownControl<AssetId | typeof NONE>({
    label,
    className: 'on-res-select',
    entries: [{ id: NONE, label: noFile() }],
    active: NONE,
    onPick: (id) => events.pick(id === NONE ? null : id),
  });
  select.root.classList.add('on-res-field', 'editor-files__slotselect');
  let shown: FileSlotView | null = null;
  const play = button('on-button editor-files__slotplay');
  play.addEventListener('click', () => {
    const chosen = shown?.chosen ?? null;
    if (chosen !== null && !isDisabled(play) && spec.kind === 'recording') spec.toggle(chosen);
  });
  const input = element('input', '');
  input.type = 'file';
  input.accept = kind === 'picture' ? UPLOAD_ACCEPT.picture : UPLOAD_ACCEPT.recording;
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
  root.append(thumb, select.root, ...(kind === 'recording' ? [play] : []), add, input);
  const refusal = element('div', 'editor-files__error editor-files__error--row');
  refusal.setAttribute('role', 'alert');
  const refusalList = element('ul', 'editor-files__errorlist');
  const dismiss = button('on-button');
  dismiss.addEventListener('click', () => events.dismiss());
  refusal.append(element('span', 'editor-files__errorglyph', SHELL_GLYPH.warning), refusalList, dismiss);
  wrapper.append(root, refusal);
  write(addLabel, words.add);
  const lit = createFlash();

  return {
    element: wrapper,
    show(view) {
      shown = view;
      const current = context().words;
      const entries: DropdownChoice<AssetId | typeof NONE>[] = [
        { id: NONE, label: noFile() },
        ...view.choices.map((choice) => ({
          id: choice.id,
          label: formatMessage(current.slot.entry, { name: choice.name, size: choice.size }),
        })),
      ];
      select.setEntries(entries);
      select.setActive(view.chosen ?? NONE);
      // A picture shows itself; a recording shows its glyph while one is chosen.
      const drawn = kind === 'picture' ? view.url !== null : view.chosen !== null;
      if (kind === 'picture' && view.url !== null && picture.getAttribute('src') !== view.url)
        picture.src = view.url;
      setHidden(none, drawn && !view.converting);
      setHidden(kind === 'picture' ? picture : glyph, !drawn || view.converting);
      write(
        none,
        view.converting
          ? current.slot.converting
          : view.chosen === null
            ? noFile()
            : current.slot.unavailable,
      );
      thumb.dataset.converting = String(view.converting);
      write(play, view.playing ? current.pause : current.play);
      const silent = view.chosen === null || view.url === null;
      setDisabled(play, silent);
      setTip(play, view.chosen !== null && view.url === null ? current.noBytes : '');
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
    land() {
      select.button.focus();
      lit.show(root);
    },
    focusRefusal: () => dismiss.focus(),
  };
}
