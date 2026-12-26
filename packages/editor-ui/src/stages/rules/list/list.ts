import type { DropPlace, RuleCategory } from '@open-northland/editor/rules';
import { bcp47Tag, countText, formatMessage } from '@open-northland/i18n';
import { type FolderId, MAX_LABEL_CHARS, type RuleId } from '@open-northland/map-format';
import {
  element,
  removeAttribute,
  setAttribute,
  setChildren,
  setStyleVar,
} from '@open-northland/ui/parts/dom';
import { revealRange } from '../../../controls/scroll.js';
import type { EditorMessages } from '../../../i18n/index.js';
import type { RuleRowView } from '../../../reading/reading.js';
import type { SeatChip } from '../../../shell/seat-ink.js';
import { listKeys } from './keys.js';
import {
  type ItemHeights,
  itemsInView,
  type ListItem,
  type ListLayout,
  layOut,
  stuckHeading,
} from './layout.js';
import { createRowDrag } from './moving/drag.js';
import { followLineDrops, type LineAim, type LineDropView } from './moving/line-drops.js';
import { createRowParts, type FolderHeadingView, type FolderItem } from './rows.js';

/** Line heights in design px, editor design values; a row keeps the 32 px target. */
const heights: ItemHeights = { folder: 34, rule: 32 };
/** Lines drawn beyond each edge of the view, in design px, so a scroll shows no gap before the next
 *  draw. */
const DRAWN_MARGIN_PX = 160;

export interface RuleListSource {
  rule(id: RuleId): RuleRowView;
  folder(item: FolderItem): FolderHeadingView;
  /** A seat's chip; undefined for a seat the roster lacks. */
  seatChip(seat: number): SeatChip | undefined;
  /** The name of a group of the rule vocabulary, which a kind glyph is read by. */
  kindName(kind: RuleCategory): string;
}

/** How a row is chosen: alone, toggled in the bulk selection, the range from the open rule, or added
 *  to the selection as Shift and an arrow walk over it. */
export type RowPick = 'select' | 'toggle' | 'range' | 'add';

export interface RuleListEvents {
  rule(id: RuleId, pick: RowPick): void;
  /** Fold or unfold a folder; `open` undefined turns it over. */
  folder(id: FolderId, open?: boolean): void;
  /** Ctrl + A: every rule the list shows. */
  pickAll(): void;
  /** Ctrl + D on a rule's line, or its duplicate tool: copy the rule, or the selection it is in. */
  duplicate(id: RuleId): void;
  /** Delete on a line: the rule or the folder's heading under the keyboard. */
  delete(line: { readonly rule: RuleId } | { readonly folder: FolderId }): void;
  /** Folder `id` named `typed` in its heading; null when the author let the name be. */
  renameFolder(id: FolderId, typed: string | null): void;
  /** The remove button of folder `id`'s heading. */
  removeFolder(id: FolderId): void;
  /** The rules a drag of rule `id` carries, in run order: the selection it is in, else itself. */
  moving(id: RuleId): readonly RuleId[];
  /** Whether rules `ids` moved to `place` would change the script. */
  moves(ids: readonly RuleId[], place: DropPlace): boolean;
  /** Rules `ids` dropped at `place`, one undo step. */
  move(ids: readonly RuleId[], place: DropPlace): void;
  /** Alt + Up or Down on rule `id`: it, or the selection, one place down (1) or up (-1). */
  step(id: RuleId, by: 1 | -1): void;
  /** Whether dragged rules may land between two rows; a filtered list takes them on a heading only. */
  dropsBetween(): boolean;
  /** What rule `id` does with the line of the opened rule a drag carries; null while none is carried. */
  lineDrop(id: RuleId): LineDropView | null;
  /** The carried line dropped on rule `id`, which takes it. */
  takeLine(id: RuleId): void;
}

export interface RuleList {
  readonly element: HTMLElement;
  /** Lay out `items` and draw the lines in view. `fit` makes the list only as tall as its lines. */
  show(items: readonly ListItem[], fit: boolean): void;
  /** Draw the lines in view again, their rows read anew. */
  redraw(): void;
  /** Scroll the first line `which` picks into view. */
  reveal(which: (item: ListItem) => boolean): void;
  /** Hand the keyboard to the line it stood on, else to the list's resting line. */
  focus(): void;
  /** Put the keyboard in the name of folder `id`'s heading, its text selected for typing over. */
  rename(id: FolderId): void;
  /** Put the keyboard on folder `id`'s heading, scrolled into view; none for a folder it does not show. */
  focusFolder(id: FolderId): void;
  dispose(): void;
}

const ruleKey = (rule: RuleId): string => `r ${rule}`;
const keyOf = (item: ListItem): string => (item.kind === 'folder' ? `f ${item.folder}` : ruleKey(item.rule));
const isFolder = (item: ListItem): boolean => item.kind === 'folder';

/**
 * The virtual rule list: only the lines in view and a margin, at fixed heights, are in the document,
 * so the largest script draws as fast as a short one; the keyboard's line stays while scrolled away.
 * One tab stop: arrows, Home and End walk it, Shift selects, Ctrl + A, Ctrl + D and Delete act on the
 * selection; after a click the arrows pan the map. F2 renames a heading, Delete removes its folder.
 */
export function createRuleList(
  words: EditorMessages['rules']['list'],
  source: RuleListSource,
  events: RuleListEvents,
): RuleList {
  const root = element('div', 'editor-rules__view');
  const scroller = element('div', 'editor-rules__scroll');
  const lines = element('ul', 'editor-rules__lines');
  scroller.append(lines);
  // A copy of the heading the top line belongs to, over the lines; the mouse folds through it, the
  // keyboard and assistive tech reach the heading itself.
  const stuck = element('div', 'editor-rules__folder editor-rules__stuck');
  stuck.setAttribute('aria-hidden', 'true');
  root.append(scroller, stuck);
  const tag = bcp47Tag();

  const heightOf = (item: ListItem): number => heights[item.kind];
  let layout: ListLayout = layOut<ListItem>([], heightOf, isFolder);
  /** Each line's place, by key. */
  let places = new Map<string, number>();
  let drawn: { readonly from: number; readonly to: number } | null = null;
  /** The line the keyboard stands on, kept while the list is drawn anew. */
  let focusKey: string | null = null;
  /** The controls drawn now, by line key. */
  let controls = new Map<string, HTMLButtonElement>();
  /** Each line drawn, by key, with what it said: a line that says the same is kept as it is, so a draw
   *  after a commit leaves a row being pressed in place. */
  let drawnLines = new Map<string, { readonly line: HTMLLIElement; readonly said: string }>();
  /** The heading the stuck copy shows, its folder, and the layout it was drawn from. */
  let stuckDrawn: { readonly item: number; readonly folder: FolderId; readonly layout: ListLayout } | null =
    null;
  /** A folder the stuck copy folded, whose heading goes to the top of the view once it is drawn. */
  let foldedFromTop: FolderId | null = null;
  /** The folder whose heading shows its name in a field. */
  let renaming: FolderId | null = null;
  /** The rules a drag carries, and the heading it would drop them on. */
  let dragged: ReadonlySet<RuleId> = new Set();
  let dropHeading: FolderId | null = null;
  /** The rule a dragged line of the opened rule is over, and what it says. */
  let lineAim: LineAim | null = null;

  setStyleVar(root, '--editor-rules-row', `${heights.rule}px`);
  setStyleVar(root, '--editor-rules-folder', `${heights.folder}px`);

  const { ruleRow, rowTool, folderHeading, folderLine } = createRowParts(
    words,
    source,
    events,
    startRenaming,
  );

  /** A folder's name in a field: Enter or leaving keeps what it holds, Esc lets the name be. */
  function nameField(item: FolderItem, view: FolderHeadingView): HTMLElement[] {
    const field = element('input', 'editor-rules__folder-field');
    field.value = view.typed;
    field.maxLength = MAX_LABEL_CHARS;
    field.setAttribute('aria-label', words.folder.nameLabel);
    let done = false;
    const finish = (typed: string | null, keyboard: boolean): void => {
      if (done) return;
      done = true;
      renaming = null;
      events.renameFolder(item.folder, typed);
      draw(true);
      const at = places.get(keyOf(item));
      if (keyboard && at !== undefined) walkTo(at);
    };
    field.addEventListener('keydown', (event) => {
      if (event.isComposing || (event.key !== 'Enter' && event.key !== 'Escape')) return;
      event.preventDefault();
      event.stopPropagation();
      finish(event.key === 'Enter' ? field.value : null, true);
    });
    field.addEventListener('blur', () => finish(field.value, false));
    return [field];
  }
  /** Put folder `id`'s name in a field, the keyboard in it. */
  function startRenaming(id: FolderId): void {
    const at = places.get(`f ${id}`);
    if (at === undefined) return;
    renaming = id;
    focusKey = `f ${id}`;
    bringIntoView(at);
    draw(true);
    const field = lines.querySelector<HTMLInputElement>('.editor-rules__folder-field');
    field?.focus();
    field?.select();
  }

  /** The line at `index`: the one drawn before while it says the same, else a new one. */
  function lineAtPlace(index: number, before: ReadonlyMap<string, { line: HTMLLIElement; said: string }>) {
    const item = layout.items[index];
    const top = layout.tops[index];
    if (item === undefined || top === undefined) return null;
    const key = keyOf(item);
    let said: string;
    let make: () => HTMLElement[];
    /** The open rule's and the bulk selection's marks, which a kept row takes in place: a row rebuilt
     *  under the click that opened it would take the keyboard with it. */
    let marks: Pick<RuleRowView, 'selected' | 'picked'> | null = null;
    if (item.kind === 'folder') {
      const view = source.folder(item);
      const named = renaming === item.folder;
      said = JSON.stringify([view, item.open, named]);
      make = () => (named ? nameField(item, view) : folderLine(item, view));
    } else {
      const view = source.rule(item.rule);
      const { selected, picked, ...shown } = view;
      marks = { selected, picked };
      said = JSON.stringify(shown);
      make = () => [ruleRow(item.rule, view), rowTool(item.rule)];
    }
    const held = before.get(key);
    const line =
      held?.said === said ? held.line : element('li', `editor-rules__line editor-rules__line--${item.kind}`);
    if (line !== held?.line) {
      const [control, ...tools] = make();
      if (control !== undefined) control.dataset.key = key;
      line.append(...(control === undefined ? [] : [control]), ...tools);
    }
    line.style.top = `${top}px`;
    markDrag(line, item);
    setAttribute(line, 'aria-posinset', String(index + 1));
    setAttribute(line, 'aria-setsize', String(layout.items.length));
    const control = line.firstElementChild;
    if (control instanceof HTMLButtonElement) {
      control.tabIndex = -1;
      controls.set(key, control);
      if (marks !== null) {
        if (marks.selected) setAttribute(control, 'aria-current', 'true');
        else removeAttribute(control, 'aria-current');
        control.toggleAttribute('data-picked', marks.picked);
      }
    }
    drawnLines.set(key, { line, said });
    return line;
  }

  /** Line `line` of `item` marked as a drag's rule or as the heading it would drop on, or as the rule a
   *  dragged line is over. */
  function markDrag(line: HTMLLIElement, item: ListItem): void {
    line.toggleAttribute('data-dragged', item.kind === 'rule' && dragged.has(item.rule));
    line.toggleAttribute('data-drop', item.kind === 'folder' && item.folder === dropHeading);
    const aimed = item.kind === 'rule' && lineAim?.rule === item.rule ? lineAim.view : null;
    if (aimed === null) delete line.dataset.lineDrop;
    else line.dataset.lineDrop = aimed.takes ? 'takes' : 'refuses';
  }

  /** The stuck copy of the heading over the top line: drawn anew only when its folder or the layout
   *  changed, otherwise only moved as the next heading pushes it. */
  function drawStuck(top: number): void {
    const heading = stuckHeading(layout, top, heights.folder);
    const item = heading === null ? undefined : layout.items[heading.item];
    const own = heading === null ? undefined : layout.tops[heading.item];
    const shows = heading !== null && item?.kind === 'folder' && own !== undefined && top > own;
    stuck.hidden = !shows;
    if (!shows) {
      stuckDrawn = null;
      return;
    }
    if (stuckDrawn?.item !== heading.item || stuckDrawn.layout !== layout) {
      folderHeading(item, source.folder(item), stuck);
      stuckDrawn = { item: heading.item, folder: item.folder, layout };
    }
    stuck.style.transform = `translateY(${heading.offset}px)`;
    stuck.toggleAttribute('data-drop', dropHeading !== null && stuckDrawn.folder === dropHeading);
  }

  /** Draw the lines in view, and the heading over them; `always` draws when the same lines are in view. */
  function draw(always: boolean): void {
    const top = scroller.scrollTop;
    const range = itemsInView(layout, top, scroller.clientHeight, DRAWN_MARGIN_PX);
    if (always || drawn === null || range.from !== drawn.from || range.to !== drawn.to) {
      const focused = lines.contains(document.activeElement);
      drawn = range;
      controls = new Map();
      const before = drawnLines;
      drawnLines = new Map();
      const shown: HTMLLIElement[] = [];
      for (let index = range.from; index < range.to; index++) {
        const line = lineAtPlace(index, before);
        if (line !== null) shown.push(line);
      }
      // The line the keyboard stands on stays while it is scrolled away, so the focus stays in the list.
      const kept = focusKey === null ? undefined : places.get(focusKey);
      if (focused && kept !== undefined && (kept < range.from || kept >= range.to)) {
        const line = lineAtPlace(kept, before);
        if (line !== null) shown.push(line);
      }
      setChildren(lines, shown);
      // One tab stop: the line the keyboard stands on, else the open rule, else the first line drawn.
      const resting =
        (focusKey === null ? undefined : controls.get(focusKey)) ??
        lines.querySelector<HTMLButtonElement>('[aria-current="true"]') ??
        controls.values().next().value;
      if (resting !== undefined && resting !== null) {
        resting.tabIndex = 0;
        if (focused && resting.dataset.key === focusKey) resting.focus({ preventScroll: true });
      }
    }
    drawStuck(top);
  }

  /** Scroll so line `index` is wholly in view, under the stuck heading. */
  function bringIntoView(index: number): void {
    const top = layout.tops[index];
    const item = layout.items[index];
    if (top === undefined || item === undefined) return;
    const below = item.kind === 'rule' ? heights.folder : 0;
    revealRange(scroller, top - below, top + heights[item.kind]);
  }

  const setLayout = (items: readonly ListItem[]): void => {
    layout = layOut(items, heightOf, isFolder);
    places = new Map(items.map((item, index) => [keyOf(item), index]));
    lines.style.height = `${layout.height}px`;
  };

  stuck.addEventListener('click', () => {
    if (stuckDrawn === null) return;
    foldedFromTop = stuckDrawn.folder;
    events.folder(stuckDrawn.folder);
  });
  scroller.addEventListener('scroll', () => draw(false));
  // The stuck heading follows every change of the list's width, the panel's drag among them; a width
  // kept from its first draw would leave rows showing beside it.
  const resize = new ResizeObserver(() => {
    stuck.style.width = `${scroller.clientWidth}px`;
    draw(true);
  });
  resize.observe(scroller);

  lines.addEventListener('focusin', (event) => {
    if (event.target instanceof HTMLElement && event.target.dataset.key !== undefined)
      focusKey = event.target.dataset.key;
  });
  /** Put the keyboard on line `index`, scrolled into view. */
  const walkTo = (index: number): void => {
    const item = layout.items[index];
    if (item === undefined) return;
    focusKey = keyOf(item);
    bringIntoView(index);
    draw(true);
    controls.get(focusKey)?.focus({ preventScroll: true });
  };
  listKeys(lines, {
    events,
    items: () => layout.items,
    at: () => (focusKey === null ? -1 : (places.get(focusKey) ?? -1)),
    walkTo,
    rename: startRenaming,
  });

  const drag = createRowDrag({
    view: root,
    scroller,
    layout: () => layout,
    ruleOf(row) {
      const item = layout.items[places.get(row.dataset.key ?? '') ?? -1];
      return item?.kind === 'rule' ? item.rule : null;
    },
    stuckAt(clientX, clientY) {
      if (stuck.hidden || stuckDrawn === null) return null;
      const box = stuck.getBoundingClientRect();
      const inside = clientX >= box.left && clientX < box.right && clientY >= box.top && clientY < box.bottom;
      return inside ? stuckDrawn.folder : null;
    },
    moving: (id) => events.moving(id),
    ghost(ids) {
      const [first] = ids;
      if (ids.length !== 1 || first === undefined) return countText(words.rules, ids.length, tag);
      const view = source.rule(first);
      const number = formatMessage(words.number, { number: view.number });
      return view.label === undefined ? number : `${number} ${view.label}`;
    },
    betweenRows: () => events.dropsBetween(),
    changes: (ids, place) => events.moves(ids, place),
    mark(ids, heading) {
      dragged = ids;
      dropHeading = heading;
      for (const [key, { line }] of drawnLines) {
        const item = layout.items[places.get(key) ?? -1];
        if (item !== undefined) markDrag(line, item);
      }
      drawStuck(scroller.scrollTop);
    },
    unfold: (folder) => events.folder(folder, true),
    drop: (ids, place) => events.move(ids, place),
  });

  const lineDrops = followLineDrops({
    view: root,
    scroller,
    itemAt(target) {
      const control =
        target instanceof Element ? target.closest('.editor-rules__line')?.firstElementChild : null;
      const key = control instanceof HTMLElement ? control.dataset.key : undefined;
      return key === undefined ? null : (layout.items[places.get(key) ?? -1] ?? null);
    },
    rowTop: (id) => layout.tops[places.get(ruleKey(id)) ?? -1],
    rowHeight: heights.rule,
    lineDrop: (id) => events.lineDrop(id),
    takeLine: (id) => events.takeLine(id),
    unfold: (folder) => events.folder(folder, true),
    mark(aim) {
      lineAim = aim;
      for (const [key, { line }] of drawnLines) {
        const item = layout.items[places.get(key) ?? -1];
        if (item !== undefined) markDrag(line, item);
      }
    },
  });

  return {
    element: root,
    show(items, fit) {
      setLayout(items);
      root.dataset.fit = String(fit);
      setStyleVar(root, '--editor-rules-height', `${layout.height}px`);
      if (foldedFromTop !== null) {
        const heading = places.get(`f ${foldedFromTop}`);
        foldedFromTop = null;
        if (heading !== undefined) scroller.scrollTop = layout.tops[heading] ?? 0;
      }
      draw(true);
    },
    redraw: () => draw(true),
    reveal(which) {
      const index = layout.items.findIndex(which);
      if (index < 0) return;
      bringIntoView(index);
      draw(true);
    },
    focus() {
      const at = focusKey === null ? undefined : places.get(focusKey);
      if (at !== undefined) walkTo(at);
      else lines.querySelector<HTMLButtonElement>('[tabindex="0"]')?.focus({ preventScroll: true });
    },
    rename: startRenaming,
    focusFolder(id) {
      const at = places.get(`f ${id}`);
      if (at !== undefined) walkTo(at);
    },
    dispose() {
      drag.dispose();
      lineDrops.dispose();
      resize.disconnect();
    },
  };
}
