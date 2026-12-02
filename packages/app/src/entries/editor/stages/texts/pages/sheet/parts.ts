import type { Language } from '@open-northland/data';
import { displayTitle, quotedWords } from '../../../../../../hud/dom/mission-book/page-segments.js';
import { element, setHidden } from '../../../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../../../i18n/index.js';
import type { FileWordsContext } from '../../files/words.js';
import { createSheetCell, type SheetCell } from './cell.js';
import { WIDEST_GAP } from './keys.js';
import { createSheetObject, mirrorObject, type SheetObjectPart } from './object.js';
import { type ReadRow, type RowLook, readSheet } from './reading.js';
import type { SheetRow, SheetView } from './rows.js';
import type { SheetEvents, SheetSide } from './sheet.js';

type TextsWords = EditorMessages['texts'];

/** What a row's picture, recording, map view or chip asks of the sheet. */
type ObjectEvents = Pick<
  SheetEvents,
  | 'pick'
  | 'upload'
  | 'dismiss'
  | 'view'
  | 'moveView'
  | 'pickPlace'
  | 'remove'
  | 'toggle'
  | 'openFile'
  | 'showOnMap'
  | 'openRule'
>;

/** The parts of one row, kept while it shows. */
export interface Parts {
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

/** The shown rows' parts, made once per row and drawn anew from each view of the page. */
export interface SheetParts {
  /** The rows' keys, top down. */
  order(): readonly string[];
  /** Every shown row's parts, top down. */
  rows(): Parts[];
  of(key: string | null | undefined): Parts | undefined;
  cellOf(key: string, side: SheetSide): SheetCell | undefined;
  /** Keep the parts of each row of `view` that keeps its kind, make those of the others, and drop
   *  those of rows gone. */
  keep(view: SheetView): void;
  /** Draw each row of `view`; `ruled` says a rule shows the page, `picking` names the row whose place
   *  the armed map waits for. */
  draw(view: SheetView, ruled: boolean, picking: string | null): void;
  /** Set the rows as the book reads them with what the base cells hold typed; whether the book sets
   *  the page's centred prose flush left. */
  dress(): boolean;
}

const NONE: RowLook = { kind: 'none' };

/** The key of the row `target` stands in; null outside the rows. */
export const keyIn = (target: EventTarget | null): string | null =>
  target instanceof Element ? (target.closest<HTMLElement>('.editor-sheet__row')?.dataset.key ?? null) : null;

/** The sheet `target` stands on. */
export const sideIn = (target: EventTarget | null): SheetSide =>
  target instanceof Element && target.closest('[data-side="beside"]') !== null ? 'beside' : 'base';

/** How a row's look names its line for the stylesheet. */
function lookName(row: SheetRow, look: RowLook): string {
  if (row.kind !== 'text') return look.kind === 'face' ? 'face' : row.kind;
  if (look.kind === 'heading') return look.solemn ? 'solemn' : 'heading';
  return look.kind === 'none' || look.kind === 'picture' || look.kind === 'face' || look.kind === 'views'
    ? 'para'
    : look.kind;
}

export function createSheetParts(
  words: TextsWords,
  names: Readonly<Record<Language, string>>,
  files: () => FileWordsContext,
  localeTag: string,
  events: ObjectEvents,
): SheetParts {
  const own = words.pages.sheet;
  const parts = new Map<string, Parts>();
  let order: string[] = [];

  const partsOf = (key: string | null | undefined): Parts | undefined =>
    key == null ? undefined : parts.get(key);
  const rows = (): Parts[] => order.flatMap((key) => partsOf(key) ?? []);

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

  function draw(each: Parts, row: SheetRow, shown: SheetView, ruled: boolean, picking: string | null): void {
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

  return {
    order: () => order,
    rows,
    of: partsOf,
    cellOf: (key, side) => (side === 'base' ? parts.get(key)?.base : parts.get(key)?.beside),
    keep(next) {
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
    },
    draw(next, ruled, picking) {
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
        draw(held, row, next, ruled, picking);
      }
    },
    dress() {
      const shown = rows();
      const read: ReadRow[] = shown.map(({ row, base }) => {
        const block =
          row.kind === 'text' && row.block?.kind === 'text' && base !== undefined
            ? { ...row.block, text: base.value() }
            : row.block;
        return { gap: row.gap, block };
      });
      const reading = readSheet(read);
      /** A row above this one already takes room, so the book sets this one apart by its empty lines. */
      let led = false;
      for (const [at, each] of shown.entries()) {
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
      return reading.centredLeft;
    },
  };
}
