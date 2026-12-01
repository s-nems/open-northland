import type { Language } from '@open-northland/data';
import type { AssetId, PageView } from '@open-northland/data/map-format';
import type { MoveTarget } from '@open-northland/editor/texts';
import { displayTitle, quotedWords } from '../../../../../hud/dom/mission-book/page-segments.js';
import {
  element,
  setAttribute,
  setChildren,
  setHidden,
  setTip,
  write,
} from '../../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../../i18n/index.js';
import { SHELL_GLYPH } from '../../../shell/glyphs.js';
import type { FileWordsContext } from '../files/words.js';
import { caretLines, typeOver } from './caret.js';
import { type CellMode, type CellPart, createSheetCell, type SheetCell } from './sheet-cell.js';
import {
  type KeyIntent,
  objectKeyIntent,
  pastedParagraphs,
  type SheetKey,
  textKeyIntent,
  WIDEST_GAP,
} from './sheet-keys.js';
import {
  createSheetObject,
  mirrorObject,
  type SheetObjectPart,
  type SheetShowOnMap,
} from './sheet-object.js';
import { type ReadRow, type RowLook, readSheet } from './sheet-reading.js';
import type { SheetRow, SheetView } from './sheet-rows.js';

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

/** A place the arrows stop at: a field of a row, or its object. */
interface Stop {
  readonly key: string;
  readonly part: CellPart | 'object';
}

/** The parts of one row, kept while it shows. */
interface Parts {
  row: SheetRow;
  look: RowLook;
  /** The row on the base sheet, and on the second one while that stands under it. */
  readonly line: HTMLElement;
  readonly under: HTMLElement;
  readonly base?: SheetCell;
  readonly beside?: SheetCell;
  readonly object?: SheetObjectPart;
  mirror: HTMLElement | null;
}

/** The sheets stand side by side from this width of the tab on, in design px: two pages and the
 *  space between them. Narrower, the second stands under the first. */
const PAIR_MIN_WIDTH = 880;

const NONE: RowLook = { kind: 'none' };

const keyOf = (event: KeyboardEvent): SheetKey => ({
  key: event.key,
  shift: event.shiftKey,
  alt: event.altKey,
  whole: event.ctrlKey || event.metaKey,
});

/** How a row's look names its line for the stylesheet. */
function lookName(row: SheetRow, look: RowLook): string {
  if (row.kind !== 'text') return look.kind === 'face' ? 'face' : row.kind;
  if (look.kind === 'heading') return look.solemn ? 'solemn' : 'heading';
  return look.kind === 'none' || look.kind === 'picture' || look.kind === 'face' || look.kind === 'views'
    ? 'para'
    : look.kind;
}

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
  // A grip for the pointer alone: the keyboard moves a row with Alt and the arrows.
  const handle = element('div', 'editor-sheet__handle', SHELL_GLYPH.grip);
  handle.draggable = true;
  setAttribute(handle, 'aria-hidden', 'true');
  setTip(handle, own.handle);
  setHidden(handle, true);
  root.append(first.leaf, second.leaf, handle);

  const parts = new Map<string, Parts>();
  let view: SheetView | null = null;
  let ruled = false;
  let picking: string | null = null;
  let order: string[] = [];
  let active: { readonly key: string; readonly side: SheetSide } | null = null;
  /** The rows selected as wholes, from `anchor` on. */
  let selected: string[] = [];
  let anchor: string | null = null;
  let centred = false;
  /** The sheets stand side by side. */
  let paired = true;
  let dragged: string | null = null;
  let handled: string | null = null;

  const partsOf = (key: string | null | undefined): Parts | undefined =>
    key == null ? undefined : parts.get(key);
  const cellOf = (key: string, side: SheetSide): SheetCell | undefined =>
    side === 'base' ? parts.get(key)?.base : parts.get(key)?.beside;
  const keyIn = (target: EventTarget | null): string | null =>
    target instanceof Element
      ? (target.closest<HTMLElement>('.editor-sheet__row')?.dataset.key ?? null)
      : null;
  const sideIn = (target: EventTarget | null): SheetSide =>
    target instanceof Element && target.closest('[data-side="beside"]') !== null ? 'beside' : 'base';

  function make(row: SheetRow): Parts {
    const line = element('div', 'editor-sheet__row');
    const under = element('div', 'editor-sheet__row');
    line.dataset.key = row.key;
    under.dataset.key = row.key;
    if (row.kind === 'text') {
      const cell = (side: SheetSide): SheetCell => {
        const made = createSheetCell();
        made.element.dataset.side = side;
        return made;
      };
      return { row, look: NONE, line, under, base: cell('base'), beside: cell('beside'), mirror: null };
    }
    const key = (): string => made.row.key;
    const object = createSheetObject(words, names, files, {
      pick: (language, id) => events.pick(key(), language, id),
      upload: (language, file) => events.upload(key(), language, file),
      dismiss: (language) => events.dismiss(key(), language),
      view: (shows) => events.view(key(), shows),
      moveView: (target) => events.moveView(key(), target),
      pickPlace: () => events.pickPlace(key()),
      remove: () => events.remove([key()]),
      toggle: events.toggle,
      openFile: events.openFile,
      showOnMap: events.showOnMap,
      openRule: events.openRule,
    });
    const made: Parts = { row, look: NONE, line, under, object, mirror: null };
    return made;
  }

  /** The rows as the book reads them with what the base cells hold typed. */
  function dress(): void {
    const rows = order.flatMap((key) => partsOf(key) ?? []);
    const read: ReadRow[] = rows.map(({ row, base }) => {
      const block =
        row.kind === 'text' && row.block?.kind === 'text' && base !== undefined
          ? { ...row.block, text: base.value() }
          : row.block;
      return { gap: row.gap, block };
    });
    const reading = readSheet(read);
    centred = reading.centredLeft;
    /** A row above this one already takes room, so the book sets this one apart by its empty lines. */
    let led = false;
    for (const [at, each] of rows.entries()) {
      const look = reading.looks[at] ?? NONE;
      each.look = look;
      const { row } = each;
      // A paragraph without words takes its place by the empty lines the page holds before it.
      const space =
        look.kind !== 'none' || row.kind !== 'text'
          ? look.space
          : !led
            ? undefined
            : row.gap === 0
              ? 'tight'
              : row.gap >= WIDEST_GAP
                ? 'wide'
                : undefined;
      for (const line of [each.line, each.under]) {
        line.dataset.look = lookName(row, look);
        line.dataset.space = space ?? '';
        line.dataset.gapped = String(led);
      }
      each.base?.dress(look);
      each.beside?.dress(look);
      if (look.kind !== 'none' && look.kind !== 'title') led = true;
    }
  }

  /** How a screen reader names a row's field: its style, and its language on the second sheet. */
  function labelOf(look: RowLook, language: Language | null): string {
    const style =
      look.kind === 'title'
        ? own.styles.title
        : look.kind === 'heading'
          ? look.solemn
            ? own.styles.solemn
            : own.styles.heading
          : look.kind === 'speech'
            ? own.styles.speech
            : look.kind === 'signature'
              ? own.styles.signature
              : own.styles.text;
    return language === null ? style : formatMessage(own.inLanguage, { style, language: names[language] });
  }

  /** What the book prints in place of `text` set as `look`: a title typed in capitals in the case the
   *  book gives it, a quote beside its portrait without its marks. */
  const faceOf = (look: RowLook, text: string): string | null =>
    look.kind === 'title'
      ? displayTitle(text, localeTag)
      : look.kind === 'speech' && look.speaker === null
        ? quotedWords(text)
        : null;

  function draw(each: Parts, row: SheetRow, shown: SheetView): void {
    each.row = row;
    const bodies = shown.rows.filter((other) => other.kind === 'text' && other.style === 'body');
    if (row.kind === 'text') {
      const lonely = bodies.length === 1 && bodies[0] === row;
      const baseText = row.base?.text ?? '';
      const stated = (who: string | null | undefined) =>
        row.stated === null ? null : { mode: row.stated, who: who ?? '' };
      each.base?.show({
        text: baseText,
        look: each.look,
        placeholder: row.style === 'title' ? own.titlePlaceholder : lonely ? own.startPlaceholder : '',
        whoPlaceholder: own.whoPlaceholder,
        label: labelOf(each.look, null),
        whoLabel: own.who,
        stale: null,
        face: faceOf(each.look, baseText),
        own: false,
        stated: stated(row.speaker?.base),
      });
      const beside = row.beside;
      const baseWho = row.speaker?.base ?? '';
      if (beside !== null)
        each.beside?.show({
          text: beside.text,
          look: each.look,
          placeholder: each.base?.words() ?? baseText,
          whoPlaceholder: baseWho === '' ? own.whoPlaceholder : baseWho,
          label: labelOf(each.look, beside.language),
          whoLabel: own.who,
          stale: beside.stale,
          face: faceOf(each.look, beside.text),
          own: true,
          stated: stated(row.speaker?.beside),
        });
      if (each.base !== undefined) setHidden(each.base.element, row.base === null);
      if (each.beside !== undefined) setHidden(each.beside.element, beside === null);
      return;
    }
    const objectView = {
      object: row,
      look: each.look,
      pending: row.pending,
      picking: picking === row.key,
      ruled,
    };
    each.object?.show(objectView);
    const besides = shown.languages.beside;
    each.mirror = besides === null ? null : mirrorObject(words, objectView, besides, events.toggle);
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
    const rows = order.flatMap((key) => partsOf(key) ?? []);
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

  function mark(): void {
    for (const [key, each] of parts) {
      const on = selected.includes(key);
      each.line.dataset.selected = String(on);
      each.under.dataset.selected = String(on);
    }
  }

  function select(keys: readonly string[]): void {
    selected = [...keys];
    if (selected.length === 0) anchor = null;
    mark();
    events.active();
  }

  /** The stops the arrows walk on one sheet, top down: each row's fields and objects. */
  function stops(side: SheetSide): Stop[] {
    return order.flatMap((key): Stop[] => {
      const each = partsOf(key);
      if (each === undefined) return [];
      if (each.object !== undefined) return side === 'base' ? [{ key, part: 'object' }] : [];
      const cell = side === 'base' ? each.base : each.beside;
      if (cell === undefined || cell.element.hidden) return [];
      const text: Stop = { key, part: 'text' };
      return cell.mode === 'speech' ? [{ key, part: 'who' }, text] : [text];
    });
  }

  function focusStop(stop: Stop | undefined, side: SheetSide, at: number | 'end'): boolean {
    const each = partsOf(stop?.key);
    if (stop === undefined || each === undefined) return false;
    if (stop.part === 'object') each.object?.element.focus();
    else cellOf(stop.key, side)?.focus(at, stop.part);
    return true;
  }

  /** Walks from row `key`'s part `part` to the stop before or after it; false at the sheet's edge. */
  function walk(key: string, part: CellPart | 'object', side: SheetSide, by: -1 | 1): boolean {
    const list = stops(side);
    const at = list.findIndex((stop) => stop.key === key && stop.part === part);
    return at >= 0 && focusStop(list[at + by], side, by < 0 ? 'end' : 0);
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

  /** The nearest row towards `by` from row `key` that holds words on the base sheet, or any row. */
  function neighbour(key: string, by: -1 | 1): Parts | undefined {
    return partsOf(order[order.indexOf(key) + by]);
  }

  function run(intent: KeyIntent, key: string, part: CellPart | 'object', side: SheetSide): void {
    const each = partsOf(key);
    const cell = cellOf(key, side);
    if (each === undefined) return;
    switch (intent.do) {
      case 'nothing':
        return;
      case 'escape':
        if (cell?.typed() === true) cell.revert();
        else if (selected.length > 0) select([]);
        else events.leave();
        dress();
        return;
      case 'all':
        anchor = order[0] ?? null;
        select(order);
        return;
      case 'walk':
        walk(key, part, side, intent.by);
        return;
      case 'edge': {
        const list = stops(side);
        focusStop(intent.to === 'first' ? list[0] : list.at(-1), side, intent.to === 'first' ? 0 : 'end');
        return;
      }
      case 'extend': {
        anchor ??= key;
        const from = order.indexOf(anchor);
        const last = selected.length === 0 ? key : (selected.at(intent.by < 0 ? 0 : -1) ?? key);
        const held = selected.length > 1 && order.indexOf(last) !== from ? last : key;
        const to = Math.min(order.length - 1, Math.max(0, order.indexOf(held) + intent.by));
        select(order.slice(Math.min(from, to), Math.max(from, to) + 1));
        return;
      }
      case 'move':
        commit(key, side, false);
        events.move(key, intent.by);
        return;
      case 'remove':
        events.remove(selected.length > 0 ? selected : [key]);
        return;
      case 'gap':
        commit(key, side, false);
        events.gap(key, intent.lines);
        return;
      case 'add': {
        if (cell === undefined) {
          events.after(key);
          return;
        }
        // An empty paragraph already waits under the row: the caret goes there.
        const under = neighbour(key, 1);
        if (under?.base !== undefined && under.row.at !== null && under.base.words().trim() === '') {
          under.base.focus(0);
          return;
        }
        cell.settle();
        events.paragraphs(key, [cell.value(), ''], 0);
        return;
      }
      case 'split': {
        const caret = cell?.caret()?.caret;
        if (cell === undefined || caret === undefined) return;
        const text = cell.words();
        cell.settle();
        events.paragraphs(key, [cell.storedAs(text.slice(0, caret.start)), text.slice(caret.end)], 0);
        return;
      }
      case 'join': {
        const lower = intent.with === 'above' ? each : neighbour(key, 1);
        const upper = intent.with === 'above' ? neighbour(key, -1) : each;
        if (lower === undefined || upper === undefined) return;
        const to = intent.with === 'above' ? upper : lower;
        // A picture or a chip takes the keyboard; a title keeps to itself.
        if (to.object !== undefined) {
          to.object.element.focus();
          return;
        }
        const titled = upper.look.kind === 'title' || lower.look.kind === 'title';
        if (titled || upper.base === undefined || lower.base === undefined || lower.row.at === null) {
          if (intent.with === 'above') upper.base?.focus('end');
          else lower.base?.focus(0);
          return;
        }
        const head = upper.base.words();
        upper.base.settle();
        lower.base.settle();
        const tail = lower.base.words();
        // The page keeps no space at a paragraph's edge, so the join puts one between the words.
        const space = head.trim() === '' || tail.trim() === '' || /\s$/u.test(head) ? '' : ' ';
        events.join(lower.row.key, upper.base.storedAs(`${head}${space}${tail}`), head.length);
        return;
      }
    }
  }

  root.addEventListener('keydown', (event) => {
    if (event.isComposing) return;
    const key = keyIn(event.target);
    const each = partsOf(key);
    if (key === null || each === undefined || !(event.target instanceof HTMLElement)) return;
    const pressed = keyOf(event);
    let intent: KeyIntent | null;
    let part: CellPart | 'object';
    const side = sideIn(event.target);
    if (event.target === each.object?.element) {
      part = 'object';
      intent = objectKeyIntent(pressed);
    } else {
      const cell = cellOf(key, side);
      const at = cell?.caret();
      if (cell === undefined || at == null) return;
      part = at.part;
      const field = part === 'who' ? cell.who : cell.field;
      // A whole-row selection answers the keys that act on rows; any other key drops it.
      if (selected.length > 1 && (event.key === 'Delete' || event.key === 'Backspace')) {
        event.preventDefault();
        events.remove(selected);
        return;
      }
      intent = textKeyIntent(pressed, {
        caret: at.caret,
        length: (field.textContent ?? '').replace(/\n$/u, '').length,
        lines: caretLines(field),
        inWho: part === 'who',
        title: each.look.kind === 'title',
        empty: cell.words().trim() === '',
        gap: each.row.gap,
        gapped: each.line.dataset.gapped === 'true',
        translation: side === 'beside',
        breaks: each.look.kind === 'para' || each.look.kind === 'none',
      });
    }
    if (intent === null) {
      if (selected.length > 0 && event.key.length === 1 && !pressed.whole) select([]);
      return;
    }
    event.preventDefault();
    if (
      selected.length > 0 &&
      intent.do !== 'extend' &&
      intent.do !== 'all' &&
      intent.do !== 'remove' &&
      intent.do !== 'escape'
    )
      select([]);
    run(intent, key, part, side);
  });

  root.addEventListener('input', () => {
    dress();
    events.active();
  });

  root.addEventListener('paste', (event) => {
    const key = keyIn(event.target);
    const side = sideIn(event.target);
    const cell = key === null ? undefined : cellOf(key, side);
    const at = cell?.caret();
    const pasted = event.clipboardData?.getData('text/plain');
    if (key === null || cell === undefined || at == null || pasted === undefined) return;
    event.preventDefault();
    const lines = pastedParagraphs(pasted);
    const [head, ...rest] = lines;
    if (head === undefined) return;
    const single = at.part === 'who' || side === 'beside' || partsOf(key)?.look.kind === 'title';
    const tail = rest.at(-1);
    if (single || tail === undefined) {
      typeOver(at.part === 'who' ? cell.who : cell.field, single ? lines.join(' ') : head);
      return;
    }
    const text = cell.words();
    cell.settle();
    events.paragraphs(
      key,
      [
        cell.storedAs(`${text.slice(0, at.caret.start)}${head}`),
        ...rest.slice(0, -1),
        `${tail}${text.slice(at.caret.end)}`,
      ],
      tail.length,
    );
  });

  root.addEventListener('copy', (event) => {
    if (selected.length < 2 || event.clipboardData === null) return;
    const texts = selected.flatMap((key) => partsOf(key)?.base?.words() ?? []);
    event.clipboardData.setData('text/plain', texts.join('\n\n'));
    event.preventDefault();
  });

  root.addEventListener('focusin', (event) => {
    const key = keyIn(event.target);
    if (key === null || partsOf(key) === undefined) return;
    active = { key, side: sideIn(event.target) };
    showHandle(key);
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

  /** A press on the sheet beside or under its rows puts the caret in the nearest one. */
  const nearest = (y: number): Parts | undefined => {
    let best: Parts | undefined;
    for (const key of order) {
      const each = partsOf(key);
      if (each === undefined) continue;
      best = each;
      if (each.line.getBoundingClientRect().bottom >= y) break;
    }
    return best;
  };
  first.leaf.addEventListener('mousedown', (event) => {
    if (event.shiftKey) {
      const to = keyIn(event.target);
      const from = active?.key;
      if (to !== null && from !== undefined && to !== from) {
        event.preventDefault();
        anchor = from;
        const a = order.indexOf(from);
        const b = order.indexOf(to);
        select(order.slice(Math.min(a, b), Math.max(a, b) + 1));
        return;
      }
    }
    if (selected.length > 0) select([]);
    if (event.target !== first.leaf && event.target !== first.lines) return;
    event.preventDefault();
    const last = partsOf(order.at(-1));
    const under = last === undefined || event.clientY > last.line.getBoundingClientRect().bottom;
    const each = nearest(event.clientY);
    if (each?.base === undefined || (under && each.object !== undefined) || each === undefined) {
      if (view?.editable === true) events.append();
    } else each.base.focus('end');
  });

  function showHandle(key: string | null): void {
    const each = partsOf(key);
    handled = each === undefined || view?.editable !== true ? null : key;
    setHidden(handle, handled === null);
    if (each === undefined) return;
    const box = each.line.getBoundingClientRect();
    const host = root.getBoundingClientRect();
    handle.style.top = `${box.top - host.top + root.scrollTop}px`;
  }
  first.lines.addEventListener('mousemove', (event) => {
    // A held button may be a drag beginning at the grip, which must stay under the pointer for it.
    if (event.buttons !== 0) return;
    const key = keyIn(event.target);
    if (key !== null && key !== handled && dragged === null) showHandle(key);
  });
  root.addEventListener('dragstart', (event) => {
    const key = event.target === handle ? handled : keyIn(event.target);
    const each = partsOf(key);
    if (key === null || each === undefined || view?.editable !== true) return;
    dragged = key;
    event.dataTransfer?.setData('text/plain', '');
    if (event.dataTransfer !== null) event.dataTransfer.effectAllowed = 'move';
    if (event.target === handle) event.dataTransfer?.setDragImage(each.line, 0, 0);
  });
  const dropAt = (y: number): { readonly before: string | null } => {
    for (const key of order) {
      const box = partsOf(key)?.line.getBoundingClientRect();
      if (box !== undefined && y < box.top + box.height / 2) return { before: key };
    }
    return { before: null };
  };
  const showDrop = (before: string | null | undefined): void => {
    for (const [key, each] of parts) each.line.dataset.drop = String(before === key);
    first.lines.dataset.drop = String(before === null);
  };
  root.addEventListener('dragover', (event) => {
    if (dragged === null) return;
    event.preventDefault();
    showDrop(dropAt(event.clientY).before);
  });
  root.addEventListener('drop', (event) => {
    if (dragged === null) return;
    event.preventDefault();
    const { before } = dropAt(event.clientY);
    const key = dragged;
    dragged = null;
    showDrop(undefined);
    if (before !== key) events.moveTo(key, before);
  });
  root.addEventListener('dragend', () => {
    dragged = null;
    showDrop(undefined);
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
    show(next, nowRuled, nowPicking) {
      view = next;
      ruled = nowRuled;
      picking = nowPicking;
      order = next.rows.map((row) => row.key);
      const keys = new Set(order);
      for (const [key, held] of parts) {
        if (keys.has(key) && held.row.kind === next.rows.find((row) => row.key === key)?.kind) continue;
        parts.delete(key);
        held.line.remove();
        held.under.remove();
      }
      for (const row of next.rows) {
        const held = parts.get(row.key) ?? make(row);
        parts.set(row.key, held);
        held.row = row;
      }
      // The sheets stand side by side by the room the sheet's place has, not by what they fill.
      if (root.parentElement !== null && watched !== root.parentElement) {
        if (watched !== null) sized?.unobserve(watched);
        watched = root.parentElement;
        sized?.observe(watched);
      }
      // The looks read the stored words first, so each cell shows them in the right shape.
      for (const row of next.rows) {
        const held = partsOf(row.key);
        if (held !== undefined) held.look = NONE;
      }
      const reading = readSheet(next.rows.map((row) => ({ gap: row.gap, block: row.block })));
      for (const [at, row] of next.rows.entries()) {
        const held = partsOf(row.key);
        if (held === undefined) continue;
        held.look = reading.looks[at] ?? NONE;
        draw(held, row, next);
      }
      root.dataset.editable = String(next.editable);
      place(next);
      dress();
      selected = selected.filter((key) => keys.has(key));
      mark();
      if (active !== null && !keys.has(active.key)) active = null;
      if (handled !== null && !keys.has(handled)) showHandle(null);
    },
    active: () => (active === null ? null : activeRow(active.key, active.side)),
    acted() {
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
