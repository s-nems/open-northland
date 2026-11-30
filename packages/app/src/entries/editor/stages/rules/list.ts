import { type FolderId, MAX_LABEL_CHARS, type RuleId } from '@open-northland/data/map-format';
import type { RuleCategory, RuleKinds } from '@open-northland/editor/rules';
import { GLYPH } from '../../../../hud/dom/icons.js';
import {
  button,
  element,
  onPress,
  setChildren,
  setDisabled,
  setStyleVar,
  setTip,
  write,
} from '../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { bcp47Tag, formatMessage, pluralForm } from '../../../../i18n/index.js';
import { SHELL_GLYPH } from '../../shell/glyphs.js';
import { keyboardFocusWithin, letterOf, lineWalk } from '../../shell/keys.js';
import { paintMark } from '../../shell/marks.js';
import type { SeatChip } from '../../shell/seat-ink.js';
import { KIND_GLYPH } from './kind-glyphs.js';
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
import type { DropPlace } from './moving/place.js';
import type { ShortForm, ShortPiece } from './short.js';

/** Line heights in design px, editor design values; a row keeps the 32 px target. */
const heights: ItemHeights = { folder: 34, rule: 32 };
/** The kinds of result a row draws before it counts the rest, an editor design value. */
const RESULT_KINDS_SHOWN = 3;
/** Lines drawn beyond each edge of the view, in design px, so a scroll shows no gap before the next
 *  draw. */
const DRAWN_MARGIN_PX = 160;

/** Where the search's phrase stands in a rule: the field, the words before it, the match and the rest. */
export interface RuleHit {
  readonly field: 'label' | 'sentence' | 'goal' | 'script';
  readonly before: string;
  readonly match: string;
  readonly after: string;
}

/** What a rule's row shows. */
export interface RuleRowView {
  readonly number: number;
  readonly label: string | undefined;
  /** What a rule without a name shows in its name's place; null for a named rule. */
  readonly short: ShortForm | null;
  readonly kinds: RuleKinds;
  /** Where the search found the rule: marked in its name, or shown beside it as the words around the
   *  phrase; null while the search has no phrase or found the rule by its number. */
  readonly hit: RuleHit | null;
  /** The repeat glyph's tooltip; null for a rule that fires once. */
  readonly repeat: string | null;
  readonly goal: boolean;
  /** Shown in the mission objectives with no text, which the player then does not see. */
  readonly goalEmpty: boolean;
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
  /** The script's only folder, which stays. */
  readonly only: boolean;
}

type FolderItem = Extract<ListItem, { readonly kind: 'folder' }>;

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

/** On a heading the right arrow unfolds its folder and the left one folds it. */
const FOLD_KEYS: Readonly<Record<string, boolean>> = { ArrowRight: true, ArrowLeft: false };
/** With Alt, the keys that move a rule one place. */
const MOVE_KEYS: Readonly<Record<string, 1 | -1>> = { ArrowDown: 1, ArrowUp: -1 };
/** The keys that step a line, with which Shift takes the rules it passes into the selection. */
const STEPS = new Set(['ArrowDown', 'ArrowUp']);
export const DELETE_KEY = 'Delete';
export const RENAME_KEY = 'F2';
export const ALL_LETTER = 'a';
/** With Ctrl, the letter that duplicates rules, as the Obiekty stage duplicates objects. */
export const DUPLICATE_LETTER = 'd';
/** The duplicate shortcut as the keyboard prints it, which the tips name. */
export const DUPLICATE_KEYS = `Ctrl + ${DUPLICATE_LETTER.toUpperCase()}`;

const ruleKey = (rule: RuleId): string => `r ${rule}`;
const keyOf = (item: ListItem): string => (item.kind === 'folder' ? `f ${item.folder}` : ruleKey(item.rule));
const isFolder = (item: ListItem): boolean => item.kind === 'folder';

/**
 * The virtual rule list: folders in run order with sticky
 * headings, a rule a row. Only the lines in view and a margin around them are in the document, laid
 * out at fixed heights, so a list of the largest script draws as fast as a short one; the line the
 * keyboard stands on stays in the document while it is scrolled away. The list is one tab stop: once
 * the keyboard put the focus in it, the arrows, Home and End walk its lines and Shift with an arrow
 * selects; after a click the arrows pan the map. Ctrl + A selects what it shows, Ctrl + D or a row's
 * duplicate tool, shown while the mouse is over the row, duplicates and Delete deletes. A
 * heading's pen or F2 puts its name in a field, which Enter or leaving keeps and Esc lets be; its bin
 * or Delete removes the folder.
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

  const seatChip = (seat: number): HTMLElement => {
    const chip = element('i', 'editor-rules__seat');
    write(chip, String(seat));
    const colours = source.seatChip(seat);
    if (colours !== undefined) {
      setStyleVar(chip, '--editor-seat', colours.fill);
      setStyleVar(chip, '--editor-seat-ink', colours.ink);
    }
    return chip;
  };
  /** A cause or an effect of the short form, cut on its own. */
  const segment = (className: string, pieces: readonly ShortPiece[]): HTMLElement => {
    const node = element('span', className);
    for (const piece of pieces) node.append(piece.kind === 'text' ? piece.text : seatChip(piece.seat));
    return node;
  };
  const shortView = ({ lead, action }: ShortForm): HTMLElement => {
    const node = element('span', 'editor-rules__short');
    node.append(segment('editor-rules__cause', lead));
    if (action === null) return node;
    const arrow = element('span', 'editor-rules__arrow');
    write(arrow, words.arrow);
    node.append(arrow, segment('editor-rules__effect', action));
    return node;
  };
  const kindGlyph = (kind: RuleCategory): HTMLElement => {
    const node = element('span', 'editor-rules__kind', KIND_GLYPH[kind]);
    const name = source.kindName(kind);
    node.setAttribute('role', 'img');
    node.setAttribute('aria-label', name);
    setTip(node, name);
    return node;
  };
  /** What kind of rule it is: the glyph of what it waits for, an arrow, the glyphs of what it does. */
  const kindsView = ({ trigger, results }: RuleKinds): HTMLElement => {
    const node = element('span', 'editor-rules__kinds');
    const waits = trigger === null ? element('span', 'editor-rules__kind') : kindGlyph(trigger);
    const shown = results.slice(0, RESULT_KINDS_SHOWN);
    if (shown.length === 0) {
      node.append(waits);
      return node;
    }
    const arrow = element('span', 'editor-rules__arrow');
    arrow.setAttribute('aria-hidden', 'true');
    write(arrow, words.arrow);
    node.append(waits, arrow, ...shown.map(kindGlyph));
    const rest = results.length - shown.length;
    if (rest > 0) {
      const more = element('small', 'editor-rules__more');
      write(more, formatMessage(words.more, { count: rest }));
      node.append(more);
    }
    return node;
  };
  const marked = (text: string): HTMLElement => {
    const node = element('mark', 'editor-rules__mark');
    write(node, text);
    return node;
  };
  /** The words around the search's phrase inside the rule, the field named where it is not the sentence. */
  const hitView = (hit: RuleHit): HTMLElement => {
    const node = element('span', 'editor-rules__found');
    const where = hit.field === 'goal' ? words.hits.goal : hit.field === 'script' ? words.hits.script : null;
    if (where !== null) {
      const label = element('small', 'editor-rules__foundfield');
      write(label, where);
      node.append(label);
    }
    node.append(hit.before, marked(hit.match), hit.after);
    return node;
  };
  /** A tag; `dashed` for a rule the game leaves out, `warn` for one the player will miss. */
  const tagView = (text: string, tip: string, look: 'dashed' | 'warn' | null = null): HTMLElement => {
    const node = element(
      'span',
      look === null ? 'editor-rules__tag' : `editor-rules__tag editor-rules__tag--${look}`,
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

  function ruleRow(id: RuleId, view: RuleRowView): HTMLButtonElement {
    const row = button('editor-rules__row');
    row.dataset.rule = id;
    if (view.selected) row.setAttribute('aria-current', 'true');
    if (view.picked) row.dataset.picked = '';
    if (view.skipped) row.dataset.skipped = '';
    const number = element('span', 'editor-rules__number');
    write(number, String(view.number));
    const { hit } = view;
    const inside = hit !== null && hit.field !== 'label' ? hit : null;
    const title = element('span', 'editor-rules__title');
    if (view.short === null) {
      const name = element('b', 'editor-rules__name');
      if (hit?.field === 'label') name.append(hit.before, marked(hit.match), hit.after);
      else write(name, view.label ?? '');
      title.append(name);
    } else if (inside === null) title.append(shortView(view.short));
    // A rule without a name is found by the words around the phrase, which stand for its short form.
    if (inside !== null) title.append(hitView(inside));
    const tags = element('span', 'editor-rules__tags');
    if (view.repeat !== null) {
      const glyph = element('span', 'editor-rules__tag editor-rules__tag--glyph', GLYPH.replay);
      glyph.setAttribute('role', 'img');
      glyph.setAttribute('aria-label', view.repeat);
      setTip(glyph, view.repeat);
      tags.append(glyph);
    }
    if (view.goalEmpty) tags.append(tagView(words.tags.goal, words.tags.goalEmptyTip, 'warn'));
    else if (view.goal) tags.append(tagView(words.tags.goal, words.tags.goalTip));
    if (view.offAtStart) tags.append(tagView(words.tags.offAtStart, words.tags.offAtStartTip));
    if (view.skipped) tags.append(tagView(words.tags.skipped, words.tags.skippedTip, 'dashed'));
    if (view.warnings > 0) {
      const tip = formatMessage(pluralForm(view.warnings, words.tags.warnings, tag), {
        count: view.warnings,
      });
      tags.append(warningMark(view.warnings, tip));
    }
    const content = element('span', 'editor-rules__content');
    content.append(number, title, tags, kindsView(view.kinds));
    row.append(content);
    onPress(row, (event) =>
      events.rule(id, event.shiftKey ? 'range' : event.ctrlKey || event.metaKey ? 'toggle' : 'select'),
    );
    return row;
  }

  function folderHeading<Into extends HTMLElement>(
    item: FolderItem,
    view: FolderHeadingView,
    into: Into,
  ): Into {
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

  /** A small button of a folder's heading, which only the mouse reaches: the keys do what it does. */
  const headingTool = (glyph: string, tip: string, run: () => void): HTMLButtonElement => {
    const tool = button('editor-rules__folder-tool', glyph);
    tool.tabIndex = -1;
    tool.setAttribute('aria-label', tip);
    setTip(tool, tip);
    tool.addEventListener('click', run);
    return tool;
  };
  /** A rule line's duplicate tool, which only the mouse reaches: Ctrl + D does what it does. */
  const rowTool = (id: RuleId): HTMLButtonElement => {
    const tip = formatMessage(words.rowDuplicate, { keys: DUPLICATE_KEYS });
    const tool = button('editor-rules__row-tool', SHELL_GLYPH.duplicate);
    tool.tabIndex = -1;
    tool.setAttribute('aria-label', tip);
    setTip(tool, tip);
    tool.addEventListener('click', () => events.duplicate(id));
    return tool;
  };
  /** A folder's heading line: the heading, which folds it, then its pen and its bin. */
  function folderLine(item: FolderItem, view: FolderHeadingView): HTMLElement[] {
    const heading = folderHeading(item, view, button('editor-rules__folder'));
    heading.addEventListener('click', () => events.folder(item.folder));
    const rename = headingTool(GLYPH.pen, words.folder.rename, () => startRenaming(item.folder));
    const remove = headingTool(GLYPH.bin, view.only ? words.folder.removeOnly : words.folder.remove, () => {
      if (!view.only) events.removeFolder(item.folder);
    });
    setDisabled(remove, view.only);
    return [heading, rename, remove];
  }
  /** A folder's name in a field: Enter or leaving keeps what it holds, Esc lets the name be. */
  function nameField(item: FolderItem, view: FolderHeadingView): HTMLElement[] {
    const field = element('input', 'editor-rules__folder-field');
    field.value = view.name;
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
      if (event.key !== 'Enter' && event.key !== 'Escape') return;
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
    if (item.kind === 'folder') {
      const view = source.folder(item);
      const named = renaming === item.folder;
      said = JSON.stringify([view, item.open, named]);
      make = () => (named ? nameField(item, view) : folderLine(item, view));
    } else {
      const view = source.rule(item.rule);
      said = JSON.stringify(view);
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
    line.setAttribute('aria-posinset', String(index + 1));
    line.setAttribute('aria-setsize', String(layout.items.length));
    const control = line.firstElementChild;
    if (control instanceof HTMLButtonElement) {
      control.tabIndex = -1;
      controls.set(key, control);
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
    if (top - below < scroller.scrollTop) scroller.scrollTop = top - below;
    else if (top + heights[item.kind] > scroller.scrollTop + scroller.clientHeight)
      scroller.scrollTop = top + heights[item.kind] - scroller.clientHeight;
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
  // A line the mouse focused leaves the arrows to the map.
  const keyboardFocused = keyboardFocusWithin(lines);
  lines.addEventListener('keydown', (event) => {
    // A folder's name field keeps its own keys.
    if (event.target instanceof HTMLInputElement) return;
    const at = focusKey === null ? -1 : (places.get(focusKey) ?? -1);
    const here = layout.items[at];
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === ALL_LETTER) {
      event.preventDefault();
      events.pickAll();
      return;
    }
    const ctrl = (event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey;
    if (ctrl && letterOf(event) === DUPLICATE_LETTER && here?.kind === 'rule') {
      event.preventDefault();
      if (!event.repeat) events.duplicate(here.rule);
      return;
    }
    if (event.key === DELETE_KEY && here !== undefined) {
      event.preventDefault();
      events.delete(here.kind === 'rule' ? { rule: here.rule } : { folder: here.folder });
      return;
    }
    const by = event.altKey && !event.ctrlKey && !event.metaKey ? MOVE_KEYS[event.key] : undefined;
    if (by !== undefined && here?.kind === 'rule') {
      event.preventDefault();
      events.step(here.rule, by);
      return;
    }
    if (event.key === RENAME_KEY && here?.kind === 'folder') {
      event.preventDefault();
      startRenaming(here.folder);
      return;
    }
    if (!keyboardFocused(event)) return;
    const unfold = FOLD_KEYS[event.key];
    if (unfold !== undefined && here?.kind === 'folder') {
      event.preventDefault();
      events.folder(here.folder, unfold);
      return;
    }
    const target = lineWalk(event.key, at, layout.items.length);
    if (target === null || layout.items[target] === undefined) return;
    event.preventDefault();
    const goes = layout.items[target];
    if (event.shiftKey && STEPS.has(event.key)) {
      if (here?.kind === 'rule') events.rule(here.rule, 'add');
      if (goes?.kind === 'rule') events.rule(goes.rule, 'add');
    }
    walkTo(target);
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
      if (ids.length !== 1 || first === undefined)
        return formatMessage(pluralForm(ids.length, words.rules, tag), { count: ids.length });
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
