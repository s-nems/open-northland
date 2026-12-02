import { caretLines, typeOver } from './caret.js';
import type { CellPart } from './cell.js';
import { type KeyIntent, objectKeyIntent, pastedParagraphs, type SheetKey, textKeyIntent } from './keys.js';
import { keyIn, type Parts, type SheetParts, sideIn } from './parts.js';
import type { RowSelection } from './selection.js';
import type { SheetEvents, SheetSide } from './sheet.js';

/** A place the arrows stop at: a field of a row, or its object. */
interface Stop {
  readonly key: string;
  readonly part: CellPart | 'object';
}

export interface SheetKeyboardDeps {
  readonly root: HTMLElement;
  readonly parts: SheetParts;
  readonly selection: RowSelection;
  /** Write what row `key`'s cell on `side` holds typed; `left` says the caret left the cell. */
  readonly commit: (key: string, side: SheetSide, left: boolean) => void;
  /** Set the rows as the book reads them with what the cells hold typed. */
  readonly dress: () => void;
  readonly events: Pick<SheetEvents, 'leave' | 'move' | 'remove' | 'gap' | 'after' | 'paragraphs' | 'join'>;
}

const keyOf = (event: KeyboardEvent): SheetKey => ({
  key: event.key,
  shift: event.shiftKey,
  alt: event.altKey,
  whole: event.ctrlKey || event.metaKey,
});

/** Answer the keys, a paste and a copy on the sheet `root`. */
export function handleSheetKeys(deps: SheetKeyboardDeps): void {
  const { root, parts, selection, commit, dress, events } = deps;
  const partsOf = parts.of;
  const cellOf = parts.cellOf;

  /** The stops the arrows walk on one sheet, top down: each row's fields and objects. */
  function stops(side: SheetSide): Stop[] {
    return parts.order().flatMap((key): Stop[] => {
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

  /** The nearest row towards `by` from row `key` that holds words on the base sheet, or any row. */
  function neighbour(key: string, by: -1 | 1): Parts | undefined {
    const order = parts.order();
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
        else if (selection.keys().length > 0) selection.select([]);
        else events.leave();
        dress();
        return;
      case 'all':
        selection.all();
        return;
      case 'walk':
        walk(key, part, side, intent.by);
        return;
      case 'edge': {
        const list = stops(side);
        focusStop(intent.to === 'first' ? list[0] : list.at(-1), side, intent.to === 'first' ? 0 : 'end');
        return;
      }
      case 'extend':
        selection.extend(key, intent.by);
        return;
      case 'move':
        commit(key, side, false);
        events.move(key, intent.by);
        return;
      case 'remove': {
        const selected = selection.keys();
        events.remove(selected.length > 0 ? selected : [key]);
        return;
      }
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
    const selected = selection.keys();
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
      if (selected.length > 0 && event.key.length === 1 && !pressed.whole) selection.select([]);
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
      selection.select([]);
    run(intent, key, part, side);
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
    const selected = selection.keys();
    if (selected.length < 2 || event.clipboardData === null) return;
    const texts = selected.flatMap((key) => partsOf(key)?.base?.words() ?? []);
    event.clipboardData.setData('text/plain', texts.join('\n\n'));
    event.preventDefault();
  });
}
