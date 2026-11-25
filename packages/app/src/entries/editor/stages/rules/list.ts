import type { FolderId, RuleId } from '@open-northland/data/map-format';
import { GLYPH } from '../../../../hud/dom/icons.js';
import { button, element, onPress, setStyleVar, setTip, write } from '../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { bcp47Tag, formatMessage, pluralForm } from '../../../../i18n/index.js';
import { keyboardFocusWithin } from '../../shell/keys.js';
import { paintMark } from '../../shell/marks.js';
import {
  type ItemHeights,
  itemsInView,
  type ListItem,
  type ListLayout,
  layOut,
  stuckHeading,
} from './layout.js';
import type { ShortForm, ShortPiece } from './short.js';

/** Line heights in design px, editor design values: a one-line row keeps the 32 px target, a row
 *  from {@link TWO_LINES_FROM_PX} shows its whole sentence on a second line. */
const ONE_LINE: ItemHeights = { folder: 34, rule: 32 };
const TWO_LINES: ItemHeights = { folder: 34, rule: 50 };
/** UI.md "Rule list": rows take two lines from this window width. */
const TWO_LINES_FROM_PX = 1800;
/** Lines drawn beyond each edge of the view, in design px, so a scroll shows no gap before the next
 *  draw. */
const DRAWN_MARGIN_PX = 160;

/** What a rule's row shows. */
export interface RuleRowView {
  readonly number: number;
  readonly label: string | undefined;
  readonly short: ShortForm;
  /** The whole sentence: the row's tooltip, and its second line in two-line rows. */
  readonly sentence: string;
  /** The repeat glyph's tooltip; null for a rule that fires once. */
  readonly repeat: string | null;
  readonly goal: boolean;
  readonly offAtStart: boolean;
  readonly skipped: boolean;
  readonly warnings: number;
  /** The rule the author opened. */
  readonly selected: boolean;
  /** In the bulk selection. */
  readonly picked: boolean;
}

/** What a folder's heading shows. */
export interface FolderHeadingView {
  readonly name: string;
  readonly count: string;
  /** Its rules with warnings. */
  readonly warned: number;
}

type FolderItem = Extract<ListItem, { readonly kind: 'folder' }>;

export interface RuleListSource {
  rule(id: RuleId): RuleRowView;
  folder(item: FolderItem): FolderHeadingView;
  /** A seat's chip colour; undefined for a seat the roster lacks. */
  seatColour(seat: number): string | undefined;
}

/** How a click on a row chooses: alone, adding to the bulk selection, or a range from the open rule. */
export type RowPick = 'select' | 'toggle' | 'range';

export interface RuleListEvents {
  rule(id: RuleId, pick: RowPick): void;
  folder(id: FolderId): void;
}

export interface RuleList {
  readonly element: HTMLElement;
  /** Lay out `items` and draw the lines in view. */
  show(items: readonly ListItem[]): void;
  /** Draw the lines in view again, their rows read anew. */
  redraw(): void;
  /** Scroll the first line `which` picks into view. */
  reveal(which: (item: ListItem) => boolean): void;
  dispose(): void;
}

const STEP_KEYS: Readonly<Record<string, 1 | -1>> = { ArrowDown: 1, ArrowUp: -1 };
const FIRST_KEY = 'Home';
const LAST_KEY = 'End';

const keyOf = (item: ListItem): string => (item.kind === 'folder' ? `f ${item.folder}` : `r ${item.rule}`);

/**
 * The virtual rule list (UI.md "Rule list", RULES.md section 8): folders in run order with sticky
 * headings, a rule a row. Only the lines in view and a margin around them are in the document, laid
 * out at fixed heights, so a list of the largest script draws as fast as a short one. The list is one
 * tab stop: once the keyboard put the focus in it, the arrows, Home and End walk its lines; after a
 * click the arrows pan the map.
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

  const twoLines =
    typeof window.matchMedia === 'function' ? window.matchMedia(`(min-width: ${TWO_LINES_FROM_PX}px)`) : null;
  let heights = ONE_LINE;
  let layout: ListLayout = layOut([], heights);
  let drawn: { readonly from: number; readonly to: number } | null = null;
  /** The line the keyboard stands on, kept while the list is drawn anew. */
  let focusKey: string | null = null;
  /** The controls drawn now, by line key. */
  let controls = new Map<string, HTMLButtonElement>();
  /** The folder the stuck heading stands for. */
  let stuckFolder: FolderId | null = null;

  const applyHeights = (): void => {
    heights = twoLines?.matches === true ? TWO_LINES : ONE_LINE;
    root.dataset.lines = heights === TWO_LINES ? 'two' : 'one';
    setStyleVar(root, '--editor-rules-row', `${heights.rule}px`);
    setStyleVar(root, '--editor-rules-folder', `${heights.folder}px`);
  };
  applyHeights();

  const seatChip = (seat: number): HTMLElement => {
    const chip = element('i', 'editor-rules__seat');
    write(chip, String(seat));
    const colour = source.seatColour(seat);
    if (colour !== undefined) setStyleVar(chip, '--editor-seat', colour);
    return chip;
  };
  const appendPieces = (into: HTMLElement, pieces: readonly ShortPiece[]): void => {
    for (const piece of pieces) into.append(piece.kind === 'text' ? piece.text : seatChip(piece.seat));
  };
  const more = (count: number): HTMLElement[] => {
    if (count === 0) return [];
    const node = element('small', 'editor-rules__more');
    write(node, formatMessage(words.more, { count }));
    return [node];
  };
  const shortView = ({ lead, moreConditions, action, moreActions }: ShortForm): HTMLElement => {
    const node = element('span', 'editor-rules__short');
    appendPieces(node, lead);
    node.append(...more(moreConditions));
    if (action === null) return node;
    node.append(` ${words.arrow} `);
    appendPieces(node, action);
    node.append(...more(moreActions));
    return node;
  };
  const tagView = (text: string, tip: string, dashed = false): HTMLElement => {
    const node = element(
      'span',
      dashed ? 'editor-rules__tag editor-rules__tag--dashed' : 'editor-rules__tag',
    );
    write(node, text);
    setTip(node, tip);
    return node;
  };
  const warningMark = (count: number, tip: string): HTMLElement => {
    const node = element('span', 'editor-mark');
    paintMark(node, 'warnings', String(count));
    setTip(node, tip);
    return node;
  };

  function ruleRow(id: RuleId): HTMLButtonElement {
    const view = source.rule(id);
    const row = button('editor-rules__row');
    row.dataset.rule = id;
    if (view.selected) row.setAttribute('aria-current', 'true');
    if (view.picked) row.dataset.picked = '';
    if (view.skipped) row.dataset.skipped = '';
    const number = element('span', 'editor-rules__number');
    write(number, String(view.number));
    const name = element('b', 'editor-rules__name');
    write(name, view.label ?? '');
    const tags = element('span', 'editor-rules__tags');
    if (view.repeat !== null) {
      const glyph = element('span', 'editor-rules__tag editor-rules__tag--glyph', GLYPH.replay);
      setTip(glyph, view.repeat);
      tags.append(glyph);
    }
    if (view.goal) tags.append(tagView(words.tags.goal, words.tags.goalTip));
    if (view.offAtStart) tags.append(tagView(words.tags.offAtStart, words.tags.offAtStartTip));
    if (view.skipped) tags.append(tagView(words.tags.skipped, words.tags.skippedTip, true));
    if (view.warnings > 0) {
      const tip = formatMessage(pluralForm(view.warnings, words.tags.warnings, tag), {
        count: view.warnings,
      });
      tags.append(warningMark(view.warnings, tip));
    }
    const sentence = element('span', 'editor-rules__sentence');
    write(sentence, view.sentence);
    row.append(number, name, shortView(view.short), tags, sentence);
    setTip(row, view.sentence);
    onPress(row, (event) =>
      events.rule(id, event.shiftKey ? 'range' : event.ctrlKey || event.metaKey ? 'toggle' : 'select'),
    );
    return row;
  }

  function folderHeading<Into extends HTMLElement>(item: FolderItem, into: Into): Into {
    const view = source.folder(item);
    into.replaceChildren();
    into.insertAdjacentHTML('afterbegin', GLYPH.down);
    into.setAttribute('aria-expanded', String(item.open));
    const name = element('b', 'editor-rules__folder-name');
    write(name, view.name);
    const count = element('span', 'editor-rules__count');
    write(count, view.count);
    into.append(name, count);
    if (view.warned > 0)
      into.append(warningMark(view.warned, formatMessage(words.folderWarned, { count: view.warned })));
    return into;
  }

  function lineAt(index: number): HTMLLIElement | null {
    const item = layout.items[index];
    const top = layout.tops[index];
    if (item === undefined || top === undefined) return null;
    const line = element('li', `editor-rules__line editor-rules__line--${item.kind}`);
    line.style.top = `${top}px`;
    line.setAttribute('aria-posinset', String(index + 1));
    line.setAttribute('aria-setsize', String(layout.items.length));
    const control =
      item.kind === 'folder' ? folderHeading(item, button('editor-rules__folder')) : ruleRow(item.rule);
    if (item.kind === 'folder') control.addEventListener('click', () => events.folder(item.folder));
    const key = keyOf(item);
    control.dataset.key = key;
    control.tabIndex = -1;
    controls.set(key, control);
    line.append(control);
    return line;
  }

  /** Draw the lines in view, and the heading over them; `always` draws when the same lines are in view. */
  function draw(always: boolean): void {
    const top = scroller.scrollTop;
    const range = itemsInView(layout, top, scroller.clientHeight, DRAWN_MARGIN_PX);
    if (always || drawn === null || range.from !== drawn.from || range.to !== drawn.to) {
      const focused = lines.contains(document.activeElement);
      drawn = range;
      controls = new Map();
      const shown: HTMLLIElement[] = [];
      for (let index = range.from; index < range.to; index++) {
        const line = lineAt(index);
        if (line !== null) shown.push(line);
      }
      lines.replaceChildren(...shown);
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
    const heading = stuckHeading(layout, top, heights);
    const item = heading === null ? undefined : layout.items[heading.item];
    const own = heading === null ? undefined : layout.tops[heading.item];
    const shows = item?.kind === 'folder' && own !== undefined && top > own;
    stuck.hidden = !shows;
    stuckFolder = shows ? item.folder : null;
    if (shows && heading !== null) {
      folderHeading(item, stuck);
      stuck.style.width = `${scroller.clientWidth}px`;
      stuck.style.transform = `translateY(${heading.offset}px)`;
    }
  }

  /** Scroll so line `index` is wholly in view, under the stuck heading. */
  function bringIntoView(index: number): void {
    const top = layout.tops[index];
    const item = layout.items[index];
    if (top === undefined || item === undefined) return;
    const below = item.kind === 'rule' ? heights.folder : 0;
    if (top - below < scroller.scrollTop) scroller.scrollTop = top - below;
    else if (top + heights[item.kind] > scroller.scrollTop + scroller.clientHeight)
      scroller.scrollTop = top + heights[item.kind] - scroller.clientHeight;
  }

  stuck.addEventListener('click', () => {
    if (stuckFolder !== null) events.folder(stuckFolder);
  });
  scroller.addEventListener('scroll', () => draw(false));
  const resize = new ResizeObserver(() => draw(true));
  resize.observe(scroller);
  const onWidth = (): void => {
    applyHeights();
    layout = layOut(layout.items, heights);
    lines.style.height = `${layout.height}px`;
    draw(true);
  };
  twoLines?.addEventListener('change', onWidth);

  lines.addEventListener('focusin', (event) => {
    if (event.target instanceof HTMLElement && event.target.dataset.key !== undefined)
      focusKey = event.target.dataset.key;
  });
  // A line the mouse focused leaves the arrows to the map (UI.md "Keyboard").
  const keyboardFocused = keyboardFocusWithin(lines);
  lines.addEventListener('keydown', (event) => {
    if (!keyboardFocused(event)) return;
    const at = layout.items.findIndex((item) => keyOf(item) === focusKey);
    const step = STEP_KEYS[event.key];
    const target =
      event.key === FIRST_KEY
        ? 0
        : event.key === LAST_KEY
          ? layout.items.length - 1
          : step === undefined
            ? null
            : Math.min(layout.items.length - 1, Math.max(0, at + step));
    const item = target === null ? undefined : layout.items[target];
    if (target === null || item === undefined) return;
    event.preventDefault();
    focusKey = keyOf(item);
    bringIntoView(target);
    draw(true);
    controls.get(focusKey)?.focus({ preventScroll: true });
  });

  return {
    element: root,
    show(items) {
      layout = layOut(items, heights);
      lines.style.height = `${layout.height}px`;
      draw(true);
    },
    redraw: () => draw(true),
    reveal(which) {
      const index = layout.items.findIndex(which);
      if (index < 0) return;
      bringIntoView(index);
      draw(true);
    },
    dispose() {
      resize.disconnect();
      twoLines?.removeEventListener('change', onWidth);
    },
  };
}
