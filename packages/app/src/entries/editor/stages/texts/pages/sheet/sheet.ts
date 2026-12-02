import type { Language } from '@open-northland/data';
import type { AssetId, PageView } from '@open-northland/data/map-format';
import type { MoveTarget } from '@open-northland/editor/texts';
import { element, setChildren, setHidden, write } from '../../../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../../../i18n/editor/index.js';
import type { FileWordsContext } from '../../files/words.js';
import type { CellMode, CellPart } from './cell.js';
import { handleSheetKeys } from './keyboard.js';
import type { SheetShowOnMap } from './object.js';
import { createSheetParts, keyIn, sideIn } from './parts.js';
import { createSheetPointer } from './pointer.js';
import type { RowLook } from './reading.js';
import type { SheetRow, SheetView } from './rows.js';
import { createRowSelection } from './selection.js';

type TextsWords = EditorMessages['texts'];

/** The sheet a cell stands on: the base one, whose rows the author lays out, or the second one. */
export type SheetSide = 'base' | 'beside';

/** Where the caret lands after an edit: a row's words at a character, or its end. */
export interface CaretPlace {
  readonly at: number | 'end';
}

export interface SheetEvents {
  /** The caret or the selection moved: the toolbar follows. */
  active(): void;
  /** Write a cell's words; `left` says the caret left the cell, so an emptied paragraph may go. */
  write(key: string, side: SheetSide, value: string, left: boolean): void;
  /** Write the speaker's name of a spoken line an editor page states. */
  speaker(key: string, side: SheetSide, name: string): void;
  /** Row `key` holds `texts[0]` and a new paragraph follows it for each further text; the caret lands
   *  in the last at `caret`. */
  paragraphs(key: string, texts: readonly string[], caret: number): void;
  /** Join row `key` to the text row above it, which then reads `text`; the caret lands at `caret`. */
  join(key: string, text: string, caret: number): void;
  gap(key: string, lines: number): void;
  move(key: string, by: -1 | 1): void;
  /** Move row `key` to stand before row `before`, or at the page's end for null. */
  moveTo(key: string, before: string | null): void;
  remove(keys: readonly string[]): void;
  /** A new empty paragraph under the picture, recording or chip of row `key`, and at the page's end. */
  after(key: string): void;
  append(): void;
  pick(key: string, language: Language | null, id: AssetId | null): void;
  upload(key: string, language: Language | null, file: File): void;
  dismiss(key: string, language: Language | null): void;
  /** The map view of row `key` shows `shows` from now on. */
  view(key: string, shows: PageView): void;
  /** The move of the game's view of row `key` goes to `target` from now on. */
  moveView(key: string, target: MoveTarget): void;
  /** Arm the map for the place the map view of row `key` shows or its move goes to. */
  pickPlace(key: string): void;
  toggle(id: AssetId): void;
  openFile(id: AssetId): void;
  readonly showOnMap: SheetShowOnMap;
  openRule(from: HTMLElement): void;
  /** Esc with nothing typed: the keyboard goes on to another control. */
  leave(): void;
  /** Whether focus going to `target` keeps the caret's row in hand, as the toolbar does. */
  keeps(target: EventTarget | null): boolean;
}

/** The row the caret is in, as the toolbar reads it. */
export interface ActiveRow {
  readonly key: string;
  readonly side: SheetSide;
  readonly row: SheetRow;
  readonly look: RowLook;
  readonly mode: CellMode;
}

export interface Sheet {
  readonly element: HTMLElement;
  /** Draw `view`; `ruled` says a rule shows the page, `picking` names the row whose place the armed
   *  map waits for. */
  show(view: SheetView, ruled: boolean, picking: string | null): void;
  /** The row the caret was last in; null before any. */
  active(): ActiveRow | null;
  /** The rows the toolbar acts on: those selected, else the caret's. */
  acted(): readonly ActiveRow[];
  /** The book sets the page's centred prose flush left. */
  centredLeft(): boolean;
  /** Write what the caret's cell holds typed, before an edit that reads the map. */
  flush(): void;
  /** Hold row `key`'s words as `mode` does and put the caret in what it asks for. */
  restyle(key: string, mode: CellMode): void;
  /** The words row `key` would store held as `mode`. */
  valueAs(key: string, mode: CellMode): string;
  /** Put the caret in row `key`'s words or speaker, or the keyboard on its object; false without the
   *  row. */
  focus(key: string, side?: SheetSide, at?: number | 'end', part?: CellPart): boolean;
  focusSlot(key: string, language: Language | null, from: 'near' | 'afar'): boolean;
  focusRefusal(key: string, language: Language | null): void;
  /** Bring row `key` into view, the keyboard left where it is. */
  reveal(key: string): void;
  dispose(): void;
}

/** The sheets stand side by side from this width of the tab on, in design px: two pages and the
 *  space between them. Narrower, the second stands under the first. */
const PAIR_MIN_WIDTH = 880;

/**
 * The open page as one sheet of the mission book the author types straight into: every heading and
 * paragraph a field set as the book sets it, stitched into one text by the keys, with pictures,
 * recordings, map views and a converted page's chips on lines of their own. With a second language the same rows
 * stand on a second sheet beside it, or under it in a narrow tab, taking translations alone.
 */
export function createSheet(
  words: TextsWords,
  names: Readonly<Record<Language, string>>,
  files: () => FileWordsContext,
  localeTag: string,
  events: SheetEvents,
): Sheet {
  const own = words.pages.sheet;
  const root = element('div', 'editor-sheet');
  const page = (side: SheetSide) => {
    const leaf = element('section', 'editor-sheet__page');
    leaf.dataset.side = side;
    const caption = element('p', 'editor-sheet__caption');
    const lines = element('div', 'editor-sheet__rows');
    leaf.append(caption, lines);
    return { leaf, caption, lines };
  };
  const first = page('base');
  const second = page('beside');
  /** The caption of the second sheet while it stands beside the first, over its column. */
  const pairCaption = element('p', 'editor-sheet__caption editor-sheet__caption--pair');
  first.leaf.append(pairCaption);

  const parts = createSheetParts(words, names, files, localeTag, events);
  const partsOf = parts.of;
  const cellOf = parts.cellOf;
  let view: SheetView | null = null;
  let active: { readonly key: string; readonly side: SheetSide } | null = null;
  let centred = false;
  /** The sheets stand side by side. */
  let paired = true;
  const selection = createRowSelection(parts, () => events.active());
  const pointer = createSheetPointer({
    root,
    leaf: first.leaf,
    lines: first.lines,
    tip: own.handle,
    parts,
    selection,
    active: () => active?.key ?? null,
    editable: () => view?.editable === true,
    events,
  });
  root.append(first.leaf, second.leaf, pointer.handle);

  /** The rows as the book reads them with what the base cells hold typed. */
  function dress(): void {
    centred = parts.dress();
  }

  /** Put each row's cells on the sheets as they stand: side by side, or the second under the first. */
  function place(shown: SheetView): void {
    const { base, beside } = shown.languages;
    const two = beside !== null;
    root.dataset.layout = !two ? 'single' : paired ? 'pair' : 'stack';
    setHidden(second.leaf, !two || paired);
    setHidden(first.caption, !two || base === null);
    setHidden(pairCaption, !two || !paired);
    if (base !== null) write(first.caption, names[base]);
    if (beside !== null) {
      write(second.caption, names[beside]);
      write(pairCaption, names[beside]);
    }
    const rows = parts.rows();
    for (const each of rows) {
      const own = each.base?.element ?? each.object?.element;
      const other = two ? (each.beside?.element ?? each.mirror) : null;
      const besideHere = paired && other != null;
      setChildren(each.line, [...(own === undefined ? [] : [own]), ...(besideHere ? [other] : [])]);
      setChildren(each.under, !paired && other != null ? [other] : []);
    }
    setChildren(
      first.lines,
      rows.map((each) => each.line),
    );
    setChildren(second.lines, two && !paired ? rows.map((each) => each.under) : []);
  }

  /** Write the speaker's name typed into row `key`'s cell, of a spoken line an editor page states. */
  function commitWho(key: string, side: SheetSide): void {
    const cell = cellOf(key, side);
    const name = cell?.takeWho() ?? null;
    if (cell === undefined || name === null) return;
    cell.who.dispatchEvent(new Event('change', { bubbles: true }));
    events.speaker(key, side, name);
  }

  function commit(key: string, side: SheetSide, left: boolean): void {
    commitWho(key, side);
    const cell = cellOf(key, side);
    if (cell === undefined || !cell.typed()) return;
    cell.settle();
    // The shell counts a field as typed in until it says its typing is written.
    cell.field.dispatchEvent(new Event('change', { bubbles: true }));
    events.write(key, side, cell.value(), left);
  }

  handleSheetKeys({ root, parts, selection, commit, dress, events });

  root.addEventListener('input', () => {
    dress();
    events.active();
  });

  root.addEventListener('focusin', (event) => {
    const key = keyIn(event.target);
    if (key === null || partsOf(key) === undefined) return;
    active = { key, side: sideIn(event.target) };
    pointer.showHandle(key);
    events.active();
  });
  root.addEventListener('focusout', (event) => {
    const key = keyIn(event.target);
    if (key === null || events.keeps(event.relatedTarget)) return;
    const next = keyIn(event.relatedTarget);
    const side = sideIn(event.target);
    // Between a speaker's name and the words it speaks the cell is still being written, but a name an
    // editor page keeps as a text of its own is written as the caret leaves it.
    if (next === key && sideIn(event.relatedTarget) === side) {
      if (event.target === cellOf(key, side)?.who) commitWho(key, side);
      return;
    }
    const cell = cellOf(key, side);
    // A paragraph left without words goes, typed in or not.
    if (cell !== undefined && side === 'base' && !cell.typed() && cell.words().trim() === '')
      events.write(key, side, '', true);
    else commit(key, side, true);
  });

  const sized =
    typeof ResizeObserver === 'undefined'
      ? null
      : new ResizeObserver(() => {
          const wide = (watched ?? root).clientWidth >= PAIR_MIN_WIDTH;
          if (wide === paired) return;
          paired = wide;
          if (view !== null) place(view);
        });
  /** The element whose width says how much room the sheets have. */
  let watched: HTMLElement | null = null;

  const activeRow = (key: string, side: SheetSide): ActiveRow | null => {
    const each = partsOf(key);
    return each === undefined
      ? null
      : { key, side, row: each.row, look: each.look, mode: cellOf(key, side)?.mode ?? 'plain' };
  };

  return {
    element: root,
    show(next, ruled, picking) {
      view = next;
      parts.keep(next);
      const keys = new Set(parts.order());
      // The sheets stand side by side by the room the sheet's place has, not by what they fill.
      if (root.parentElement !== null && watched !== root.parentElement) {
        if (watched !== null) sized?.unobserve(watched);
        watched = root.parentElement;
        sized?.observe(watched);
      }
      parts.draw(next, ruled, picking);
      root.dataset.editable = String(next.editable);
      place(next);
      dress();
      selection.keep(keys);
      if (active !== null && !keys.has(active.key)) active = null;
      const handled = pointer.handled();
      if (handled !== null && !keys.has(handled)) pointer.showHandle(null);
    },
    active: () => (active === null ? null : activeRow(active.key, active.side)),
    acted() {
      const selected = selection.keys();
      if (selected.length > 0) return selected.flatMap((key) => activeRow(key, 'base') ?? []);
      const row = active === null ? null : activeRow(active.key, active.side);
      return row === null ? [] : [row];
    },
    centredLeft: () => centred,
    flush() {
      if (active !== null) commit(active.key, active.side, false);
    },
    restyle(key, mode) {
      const cell = cellOf(key, 'base');
      if (cell === undefined) return;
      cell.be(mode);
      dress();
      cell.focus('end', mode === 'speech' ? 'who' : 'text');
    },
    valueAs(key, mode) {
      const cell = cellOf(key, 'base');
      return cell === undefined ? '' : cell.storedAs(cell.words(), mode);
    },
    focus(key, side = 'base', at = 'end', part = 'text') {
      const each = partsOf(key);
      if (each === undefined) return false;
      if (each.object !== undefined) each.object.element.focus();
      else cellOf(key, side)?.focus(at, part);
      return true;
    },
    focusSlot(key, language, from) {
      const object = partsOf(key)?.object;
      if (object === undefined) return false;
      object.element.focus();
      return object.focusSlot(language, from);
    },
    focusRefusal(key, language) {
      partsOf(key)?.object?.focusRefusal(language);
    },
    reveal(key) {
      partsOf(key)?.line.scrollIntoView({ block: 'center' });
    },
    dispose() {
      sized?.disconnect();
    },
  };
}
