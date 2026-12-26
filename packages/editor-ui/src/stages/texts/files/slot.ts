import type { AssetId } from '@open-northland/data';
import { formatMessage } from '@open-northland/i18n';
import { GLYPH } from '@open-northland/ui/icons';
import {
  button,
  element,
  isDisabled,
  setDisabled,
  setHidden,
  setTip,
  write,
} from '@open-northland/ui/parts/dom';
import { type DropdownChoice, dropdownControl } from '@open-northland/ui/parts/dropdown';
import { createFlash } from '../../../controls/flash.js';
import { SHELL_GLYPH } from '../../../shell/glyphs.js';
import { UPLOAD_ACCEPT } from './tab.js';
import type { FileWordsContext } from './words.js';

/** The select's choice of no file. */
const NONE = 'none';

/** What a slot holds: a picture; a recording, which its one control plays, pauses and resumes
 *  through `toggle` as the mission book's narration row does; or a film, shown as its poster, which
 *  its control plays in a window through `watch`. */
export type SlotSpec =
  | { readonly kind: 'picture' }
  | { readonly kind: 'recording'; readonly toggle: (id: AssetId) => void }
  | { readonly kind: 'film'; readonly watch: (id: AssetId) => void };

/** One file the slot offers. */
export interface SlotChoice {
  readonly id: AssetId;
  readonly name: string;
  readonly size: string;
}

export interface FileSlotView {
  readonly choices: readonly SlotChoice[];
  readonly chosen: AssetId | null;
  /** The chosen file's URL, a film's poster's, or null when none is chosen or its bytes are not in
   *  the session. */
  readonly url: string | null;
  /** An upload into the slot still converts. */
  readonly converting: boolean;
  /** A film that converts into the slot: its job and its step in words. */
  readonly progress: { readonly key: number; readonly text: string } | null;
  /** The key of a converted film that waits for the author's picture before it enters the slot. */
  readonly poster: number | null;
  /** Why the slot's last upload was refused. */
  readonly refusals: readonly string[];
  /** The chosen recording sounds now. */
  readonly playing: boolean;
}

export interface FileSlotEvents {
  pick(id: AssetId | null): void;
  upload(file: File): void;
  dismiss(): void;
  /** What a film's slot asks of the films that convert into it. */
  readonly films?: SlotFilms;
}

/** A film that converts or waits for its poster, as a slot stops it or answers it. */
export interface SlotFilms {
  /** Stops the film that converts under `key`. */
  cancel(key: number): void;
  /** Takes `file` as the poster of the film that waits under `key`. */
  poster(key: number, file: File): void;
  /** Lets the film that waits under `key` go. */
  drop(key: number): void;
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

/** A file slot: a select of the map's files of its kind, and „Dodaj plik”, which uploads a file and
 *  puts it in the slot in one step. */
export function createFileSlot(
  context: () => FileWordsContext,
  spec: SlotSpec,
  label: string,
  events: FileSlotEvents,
): FileSlot {
  const { words } = context();
  const { kind } = spec;
  const noFile = () => {
    const { slot } = context().words;
    return kind === 'picture' ? slot.none : kind === 'film' ? slot.noFilm : slot.noRecording;
  };
  /** A picture or a film shows a picture; a recording shows its glyph. */
  const pictured = kind !== 'recording';
  const wrapper = element('div', 'editor-files__slotbox');
  const root = element('div', 'editor-files__slot');
  root.dataset.kind = kind;
  const thumb = element('div', 'editor-files__thumb');
  const picture = element('img', '');
  picture.alt = '';
  const glyph = element('span', 'editor-files__thumbglyph', SHELL_GLYPH.sound);
  const none = element('span', '');
  thumb.append(pictured ? picture : glyph, none);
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
    if (chosen === null || isDisabled(play)) return;
    if (spec.kind === 'recording') spec.toggle(chosen);
    else if (spec.kind === 'film') spec.watch(chosen);
  });
  const cancel = button('on-button');
  cancel.addEventListener('click', () => {
    const key = shown?.progress?.key ?? shown?.poster ?? null;
    if (key === null) return;
    if (shown?.poster === key) events.films?.drop(key);
    else events.films?.cancel(key);
  });
  const posterInput = element('input', '');
  posterInput.type = 'file';
  posterInput.accept = UPLOAD_ACCEPT.picture;
  posterInput.hidden = true;
  posterInput.addEventListener('change', () => {
    const [file] = posterInput.files ?? [];
    posterInput.value = '';
    const key = shown?.poster ?? null;
    if (file !== undefined && key !== null) events.films?.poster(key, file);
  });
  const choosePoster = button('on-button on-button--primary');
  choosePoster.addEventListener('click', () => posterInput.click());
  const input = element('input', '');
  input.type = 'file';
  input.accept = UPLOAD_ACCEPT[kind];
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
  /** The buttons that take each other's place while a film converts, the one to press next first. */
  const taking = [choosePoster, cancel, add];
  root.append(
    thumb,
    select.root,
    ...(kind === 'picture' ? [] : [play]),
    add,
    choosePoster,
    cancel,
    input,
    posterInput,
  );
  const refusal = element('div', 'editor-files__error editor-files__error--row');
  refusal.setAttribute('role', 'alert');
  const refusalList = element('ul', 'editor-files__errorlist');
  const dismiss = button('on-button');
  dismiss.addEventListener('click', () => events.dismiss());
  refusal.append(element('span', 'editor-files__errorglyph', GLYPH.warning), refusalList, dismiss);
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
      // A picture or a film's poster shows itself; a recording shows its glyph while one is chosen.
      const drawn = pictured ? view.url !== null : view.chosen !== null;
      if (pictured && view.url !== null && picture.getAttribute('src') !== view.url) picture.src = view.url;
      setHidden(none, drawn && !view.converting);
      setHidden(pictured ? picture : glyph, !drawn || view.converting);
      write(
        none,
        view.poster !== null
          ? current.films.posterNeeded
          : view.progress !== null
            ? view.progress.text
            : view.converting
              ? current.slot.converting
              : view.chosen === null
                ? noFile()
                : current.slot.unavailable,
      );
      thumb.dataset.converting = String(view.converting);
      write(play, kind === 'film' ? current.films.watch : view.playing ? current.pause : current.play);
      const waits = view.poster !== null;
      write(cancel, waits ? current.films.posterDrop : current.films.cancel);
      setTip(cancel, waits ? current.films.posterDrop : current.films.cancelTip);
      setHidden(cancel, view.progress === null && !waits);
      write(choosePoster, current.films.posterChoose);
      setHidden(choosePoster, !waits);
      setHidden(add, view.progress !== null || waits);
      if (taking.some((each) => each.hidden && each === document.activeElement))
        taking.find((each) => !each.hidden)?.focus();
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
