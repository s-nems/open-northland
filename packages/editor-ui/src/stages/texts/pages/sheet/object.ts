import type { AssetId, Language } from '@open-northland/data';
import type { MoveTarget } from '@open-northland/editor/texts';
import { formatMessage } from '@open-northland/i18n';
import type { PageView } from '@open-northland/map-format';
import { button, element, setAttribute, setHidden, setTip, write } from '@open-northland/ui/parts/dom';
import { figureBox } from '@open-northland/world-view/mission-book/markup';
import type { EditorMessages } from '../../../../i18n/index.js';
import { SHELL_GLYPH } from '../../../../shell/glyphs.js';
import { createShowOnMap } from '../../../../shell/map/show-on-map.js';
import { createFileSlot, type FileSlot, type SlotFilms } from '../../files/slot.js';
import type { FileWordsContext } from '../../files/words.js';
import { createSheetMove } from './camera-move.js';
import { createSheetView, drawLens } from './map-view.js';
import type { RowLook } from './reading.js';
import type { SheetObject, SheetVoiceSlot } from './rows.js';

type TextsWords = EditorMessages['texts'];

/** The key a film's slot is kept under beside the picture's and the recordings'. */
const FILM_SLOT = 'film';
/** The play mark over a film's poster: a dark disc with a light triangle, as the book draws it. */
const FILM_MARK =
  '<svg viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="22"/><path d="M19 14.5v19l15-9.5z"/></svg>';

export interface SheetObjectEvents {
  /** What a slot asks for: the picture's for a null `language`, else that language's recording's. */
  pick(language: Language | null, id: AssetId | null): void;
  upload(language: Language | null, file: File): void;
  dismiss(language: Language | null): void;
  /** Plays a recording from its start, or holds or resumes the one that plays. */
  toggle(id: AssetId): void;
  /** Plays a film in a window. */
  watch(id: AssetId): void;
  /** Stops a film that converts into the object or answers the poster it waits for. */
  readonly films: SlotFilms;
  openFile(id: AssetId): void;
  /** „Pokaż na mapie” of a chip, which moves the view to the nodes of the page's map it shows. */
  readonly showOnMap: SheetShowOnMap;
  /** Open the first rule that shows the page, where the author sets what the game does beside it. */
  openRule(from: HTMLElement): void;
  /** A map view shows `shows` from now on. */
  view(shows: PageView): void;
  /** A converted page's move takes the game's view to `target` from now on. */
  moveView(target: MoveTarget): void;
  /** Arm the map for the place a map view shows or a move goes to. */
  pickPlace(): void;
  /** Take the object off the page, as Delete does. */
  remove(): void;
}

export interface SheetObjectView {
  readonly object: SheetObject;
  readonly look: RowLook;
  readonly pending: boolean;
  /** The armed map waits for the place of this map view or move. */
  readonly picking: boolean;
  /** A rule shows the page, so a move of the game's view offers the way to it. */
  readonly ruled: boolean;
}

export interface SheetObjectPart {
  /** The thing itself, which takes the keyboard and the frame of a selection. */
  readonly element: HTMLElement;
  show(view: SheetObjectView): void;
  /** Put the keyboard on a slot of its panel, outlining it for a moment from afar; false without one. */
  focusSlot(language: Language | null, from: 'near' | 'afar'): boolean;
  focusRefusal(language: Language | null): void;
}

/** A recording's line: a sound glyph, its name and the button that plays it. */
function voiceLine(
  words: TextsWords,
  toggle: (id: AssetId) => void,
): { readonly element: HTMLElement; show(slot: SheetVoiceSlot | undefined): void } {
  const own = words.pages.sheet;
  const line = element('span', 'editor-sheet__voice');
  const glyph = element('span', 'editor-sheet__glyph', SHELL_GLYPH.sound);
  const name = element('span', 'editor-sheet__voicename editor-maptext');
  const play = button('editor-sheet__play', SHELL_GLYPH.play);
  let held: AssetId | null = null;
  play.addEventListener('click', (event) => {
    event.stopPropagation();
    if (held !== null) toggle(held);
  });
  line.append(glyph, name, play);
  return {
    element: line,
    show(slot) {
      held = slot?.slot.url == null ? null : slot.slot.chosen;
      write(name, slot?.name ?? own.voiceNone);
      line.dataset.empty = String(slot?.name == null);
      setHidden(play, held === null);
      const label = slot?.slot.playing === true ? own.pause : own.play;
      setAttribute(play, 'aria-label', label);
      setAttribute(play, 'aria-pressed', String(slot?.slot.playing === true));
      setTip(play, label);
    },
  };
}

/** The picture of a row as the book sets it: framed, as an oval portrait, or as a speaker's face; a
 *  film's poster framed with a play mark over it. */
function figure(
  host: HTMLElement,
  object: Extract<SheetObject, { kind: 'picture' | 'film' }>,
  look: RowLook,
): void {
  const { size, slot } = object;
  if (size === null || slot.url === null) {
    host.className = 'editor-sheet__figure editor-sheet__figure--none';
    host.replaceChildren();
    return;
  }
  const { w, h, portrait } = figureBox(size);
  if (object.kind === 'film') {
    host.className = 'editor-sheet__figure on-book__fig editor-sheet__figure--film';
    const image = element('img', 'on-book__img');
    image.src = slot.url;
    image.alt = '';
    image.draggable = false;
    image.width = w;
    image.height = h;
    const plate = element('span', 'on-book__plate');
    plate.append(image, element('span', 'editor-sheet__filmmark', FILM_MARK));
    host.replaceChildren(plate);
    return;
  }
  const face = look.kind === 'face';
  host.className = `editor-sheet__figure on-book__fig${portrait && !face ? ' on-book__fig--portrait' : ''}`;
  const image = element(
    'img',
    face ? 'on-book__face' : `on-book__img${portrait ? ' on-book__img--portrait' : ''}`,
  );
  image.src = slot.url;
  image.alt = '';
  image.draggable = false;
  if (!face) {
    image.width = w;
    image.height = h;
  }
  if (face || portrait) host.replaceChildren(image);
  else {
    const plate = element('span', 'on-book__plate');
    plate.append(image);
    host.replaceChildren(plate);
  }
}

/** What an object row shows on the second sheet, where it is the base sheet's to change. */
export function mirrorObject(
  words: TextsWords,
  view: SheetObjectView,
  language: Language,
  toggle: (id: AssetId) => void,
): HTMLElement {
  const root = element('div', 'editor-sheet__object editor-sheet__object--mirror');
  const { object } = view;
  root.dataset.kind = object.kind;
  if (object.kind === 'picture' || object.kind === 'film') {
    const host = element('div', '');
    figure(host, object, view.look);
    root.append(host);
  } else if (object.kind === 'voice') {
    const line = voiceLine(words, toggle);
    line.show(object.slots.find((slot) => slot.language === language));
    root.append(line.element);
  } else if (object.kind === 'view') {
    // A view shows the same place in every language.
    const host = element('div', '');
    if (!view.pending) drawLens(host, object);
    root.append(host);
  } else {
    const chip = element('span', 'editor-sheet__chip editor-maptext');
    write(chip, object.label);
    root.append(chip);
  }
  return root;
}

/** „Pokaż na mapie” of a chip: its words, and the move of the view to the chip's nodes. */
export interface SheetShowOnMap {
  readonly words: EditorMessages['shell'];
  show(nodes: readonly { readonly hx: number; readonly hy: number }[]): void;
}

/** A thing of the sheet the author does not type: a picture, a recording, a map view or a converted
 *  page's chip. It takes the keyboard as one thing; while it holds it, a panel under it offers what
 *  can be changed. */
export function createSheetObject(
  words: TextsWords,
  names: Readonly<Record<Language, string>>,
  files: () => FileWordsContext,
  events: SheetObjectEvents,
): SheetObjectPart {
  const own = words.pages;
  const sheet = own.sheet;
  const root = element('div', 'editor-sheet__object');
  root.tabIndex = 0;
  root.draggable = true;
  root.setAttribute('role', 'group');
  const face = element('div', 'editor-sheet__figure');
  // A click on a film's poster plays it, as it does in the book.
  face.addEventListener('click', () => {
    const object = shown?.object;
    if (object?.kind === 'film' && object.slot.chosen !== null && object.slot.url !== null)
      events.watch(object.slot.chosen);
  });
  const waits = element('span', 'editor-sheet__waits');
  const voice = voiceLine(words, events.toggle);
  const chip = element('span', 'editor-sheet__chip editor-maptext');
  const panel = element('div', 'editor-sheet__panel');
  const explain = element('p', 'editor-sheet__explain');
  const inFiles = button('on-button');
  write(inFiles, own.marks.inFiles);
  const toRule = button('on-button');
  write(toRule, sheet.openRule);
  toRule.addEventListener('click', () => events.openRule(toRule));
  const slots = element('div', 'editor-sheet__slots');
  const hint = element('p', 'editor-sheet__hint');
  write(hint, sheet.objectHint);
  const showChip = createShowOnMap(events.showOnMap.words);
  const view = createSheetView(words, events);
  const move = createSheetMove(words, events);
  panel.append(explain, slots, view.controls, move.controls, showChip.element, inFiles, toRule, hint);
  root.append(face, waits, voice.element, view.lens, chip, panel);
  // A press inside the panel is the panel's: the sheet's keys and drags leave it alone.
  panel.addEventListener('keydown', (event) => event.stopPropagation());
  panel.addEventListener('dragstart', (event) => event.preventDefault());

  let shown: SheetObjectView | null = null;
  inFiles.addEventListener('click', () => {
    const object = shown?.object;
    if (object?.kind === 'chip' && object.file !== null) events.openFile(object.file);
  });
  const made = new Map<string, { readonly row: HTMLElement; readonly slot: FileSlot }>();
  /** The key the slot of `language` is kept under: a film's, the picture's, or a recording's. */
  const slotKey = (language: Language | null): string =>
    shown?.object.kind === 'film' ? FILM_SLOT : (language ?? '');
  /** The slot of the picture or the film, or of a recording in `language`, made as it first shows. */
  const slotOf = (language: Language | null, film = false) => {
    const key = film ? FILM_SLOT : (language ?? '');
    const known = made.get(key);
    if (known !== undefined) return known;
    const row = element('div', 'editor-sheet__slot');
    const slot = createFileSlot(
      files,
      film
        ? { kind: 'film', watch: events.watch }
        : language === null
          ? { kind: 'picture' }
          : { kind: 'recording', toggle: events.toggle },
      film
        ? own.film
        : language === null
          ? own.picture
          : formatMessage(own.voiceIn, { language: names[language] }),
      {
        pick: (id) => events.pick(language, id),
        upload: (file) => events.upload(language, file),
        dismiss: () => events.dismiss(language),
        films: events.films,
      },
    );
    if (language !== null) {
      const tag = element('span', 'editor-texts__tag');
      write(tag, names[language]);
      row.append(tag);
    }
    row.append(slot.element);
    const kept = { row, slot };
    made.set(key, kept);
    return kept;
  };

  return {
    element: root,
    show(shownView) {
      shown = shownView;
      const { object } = shownView;
      root.dataset.kind = object.kind;
      root.dataset.pending = String(shownView.pending);
      setHidden(face, (object.kind !== 'picture' && object.kind !== 'film') || shownView.pending);
      setHidden(waits, !shownView.pending);
      setHidden(voice.element, object.kind !== 'voice' || shownView.pending);
      setHidden(chip, (object.kind !== 'chip' && object.kind !== 'move') || shownView.pending);
      // A view or a move waiting for what it shows says so in its place on the sheet.
      setHidden(
        explain,
        object.kind !== 'chip' && ((object.kind !== 'view' && object.kind !== 'move') || shownView.pending),
      );
      setHidden(inFiles, object.kind !== 'chip' || object.file === null);
      setHidden(view.lens, object.kind !== 'view' || shownView.pending);
      setHidden(view.controls, object.kind !== 'view');
      setHidden(move.controls, object.kind !== 'move');
      const nodes =
        object.kind === 'chip' || object.kind === 'view' || object.kind === 'move' ? object.nodes : [];
      showChip.set(nodes.length === 0 ? null : () => events.showOnMap.show(nodes));
      setHidden(toRule, object.kind !== 'move' || shownView.pending || !shownView.ruled);
      setHidden(slots, object.kind === 'chip' || object.kind === 'view' || object.kind === 'move');
      switch (object.kind) {
        case 'picture': {
          figure(face, object, shownView.look);
          setTip(face, '');
          write(waits, sheet.pictureWaits);
          const { row, slot } = slotOf(null);
          slot.show(object.slot);
          slots.replaceChildren(row);
          setAttribute(root, 'aria-label', sheet.kinds.picture);
          break;
        }
        case 'film': {
          figure(face, object, shownView.look);
          write(waits, sheet.filmWaits);
          const { row, slot } = slotOf(null, true);
          slot.show(object.slot);
          slots.replaceChildren(row);
          setAttribute(
            root,
            'aria-label',
            object.name === null ? sheet.kinds.film : formatMessage(sheet.filmNamed, { name: object.name }),
          );
          setTip(face, object.slot.url === null ? '' : sheet.playFilm);
          break;
        }
        case 'voice': {
          voice.show(object.slots[0]);
          write(waits, sheet.voiceWaits);
          slots.replaceChildren(
            ...object.slots.map((each) => {
              const { row, slot } = slotOf(each.language);
              slot.show(each.slot);
              return row;
            }),
          );
          setAttribute(root, 'aria-label', sheet.kinds.voice);
          break;
        }
        case 'view': {
          view.show(object, shownView.pending, shownView.picking);
          write(waits, sheet.viewWaits);
          const { shows } = object;
          write(explain, shows === null ? '' : sheet.view.explain[shows.kind]);
          setAttribute(root, 'aria-label', object.label);
          break;
        }
        case 'move':
          move.show(object, shownView.pending, shownView.picking);
          write(waits, sheet.moveWaits);
          write(chip, object.label);
          write(explain, object.explain);
          chip.dataset.mark = 'move';
          setAttribute(root, 'aria-label', object.label);
          setAttribute(root, 'aria-description', object.explain);
          break;
        case 'chip':
          write(chip, object.label);
          write(explain, object.explain);
          chip.dataset.mark = object.mark;
          setAttribute(root, 'aria-label', object.label);
          setAttribute(root, 'aria-description', object.explain);
          break;
      }
    },
    focusSlot(language, from) {
      const slot = made.get(slotKey(language))?.slot;
      if (slot === undefined || shown?.object.kind === 'chip' || shown?.object.kind === 'move') return false;
      if (from === 'afar') slot.land();
      else slot.focus();
      return true;
    },
    focusRefusal(language) {
      made.get(slotKey(language))?.slot.focusRefusal();
    },
  };
}
