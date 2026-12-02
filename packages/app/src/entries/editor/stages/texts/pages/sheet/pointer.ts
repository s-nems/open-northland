import { element, setAttribute, setHidden, setTip } from '../../../../../../hud/dom/parts/dom.js';
import { SHELL_GLYPH } from '../../../../shell/glyphs.js';
import { keyIn, type Parts, type SheetParts } from './parts.js';
import type { RowSelection } from './selection.js';
import type { SheetEvents } from './sheet.js';

export interface SheetPointerDeps {
  readonly root: HTMLElement;
  /** The base sheet and its rows, where a press beside the rows and the grip act. */
  readonly leaf: HTMLElement;
  readonly lines: HTMLElement;
  /** The grip's tip. */
  readonly tip: string;
  readonly parts: SheetParts;
  readonly selection: RowSelection;
  /** The row the caret was last in, null before any. */
  readonly active: () => string | null;
  /** The author adds, moves and styles rows. */
  readonly editable: () => boolean;
  readonly events: Pick<SheetEvents, 'append' | 'moveTo'>;
}

export interface SheetPointer {
  /** The grip a row is dragged by, which the sheet holds. */
  readonly handle: HTMLElement;
  /** Stand the grip beside row `key`, or hide it for null or on a sheet the author does not lay out. */
  showHandle(key: string | null): void;
  /** The row the grip stands beside; null while it is hidden. */
  handled(): string | null;
}

/** What the pointer does on the sheet: a press beside the rows, a press with Shift selecting rows, and
 *  the grip that drags a row to another place. */
export function createSheetPointer(deps: SheetPointerDeps): SheetPointer {
  const { root, leaf, lines, parts, selection, events } = deps;
  const partsOf = parts.of;
  // A grip for the pointer alone: the keyboard moves a row with Alt and the arrows.
  const handle = element('div', 'editor-sheet__handle', SHELL_GLYPH.grip);
  handle.draggable = true;
  setAttribute(handle, 'aria-hidden', 'true');
  setTip(handle, deps.tip);
  setHidden(handle, true);
  let dragged: string | null = null;
  let handled: string | null = null;

  /** A press on the sheet beside or under its rows puts the caret in the nearest one. */
  const nearest = (y: number): Parts | undefined => {
    let best: Parts | undefined;
    for (const key of parts.order()) {
      const each = partsOf(key);
      if (each === undefined) continue;
      best = each;
      if (each.line.getBoundingClientRect().bottom >= y) break;
    }
    return best;
  };
  leaf.addEventListener('mousedown', (event) => {
    if (event.shiftKey) {
      const to = keyIn(event.target);
      const from = deps.active();
      if (to !== null && from !== null && to !== from) {
        event.preventDefault();
        selection.span(from, to);
        return;
      }
    }
    if (selection.keys().length > 0) selection.select([]);
    if (event.target !== leaf && event.target !== lines) return;
    event.preventDefault();
    const last = partsOf(parts.order().at(-1));
    const under = last === undefined || event.clientY > last.line.getBoundingClientRect().bottom;
    const each = nearest(event.clientY);
    if (each?.base === undefined || (under && each.object !== undefined) || each === undefined) {
      if (deps.editable()) events.append();
    } else each.base.focus('end');
  });

  function showHandle(key: string | null): void {
    const each = partsOf(key);
    handled = each === undefined || !deps.editable() ? null : key;
    setHidden(handle, handled === null);
    if (each === undefined) return;
    const box = each.line.getBoundingClientRect();
    const host = root.getBoundingClientRect();
    handle.style.top = `${box.top - host.top + root.scrollTop}px`;
  }
  lines.addEventListener('mousemove', (event) => {
    // A held button may be a drag beginning at the grip, which must stay under the pointer for it.
    if (event.buttons !== 0) return;
    const key = keyIn(event.target);
    if (key !== null && key !== handled && dragged === null) showHandle(key);
  });
  root.addEventListener('dragstart', (event) => {
    const key = event.target === handle ? handled : keyIn(event.target);
    const each = partsOf(key);
    if (key === null || each === undefined || !deps.editable()) return;
    dragged = key;
    event.dataTransfer?.setData('text/plain', '');
    if (event.dataTransfer !== null) event.dataTransfer.effectAllowed = 'move';
    if (event.target === handle) event.dataTransfer?.setDragImage(each.line, 0, 0);
  });
  const dropAt = (y: number): { readonly before: string | null } => {
    for (const key of parts.order()) {
      const box = partsOf(key)?.line.getBoundingClientRect();
      if (box !== undefined && y < box.top + box.height / 2) return { before: key };
    }
    return { before: null };
  };
  const showDrop = (before: string | null | undefined): void => {
    for (const each of parts.rows()) each.line.dataset.drop = String(before === each.row.key);
    lines.dataset.drop = String(before === null);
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

  return { handle, showHandle, handled: () => handled };
}
