import { GLYPH } from '../../../../../hud/dom/icons.js';
import {
  button,
  element,
  setAttribute,
  setDisabled,
  setHidden,
  setStyleVar,
  setTip,
  write,
} from '../../../../../hud/dom/parts/dom.js';
import { focusBack } from '../../../shell/armed.js';
import { keyboardFocusWithin, lineWalk } from '../../../shell/keys.js';
import { createNote, type Note } from '../../../shell/note.js';

/** Design px of a row, a name over a line of detail. An editor design value. */
const THING_ROW_PX = 48;
/** Rows drawn beyond each edge of a list's view, in design px, so a scroll shows no gap before the next
 *  draw. */
const DRAWN_MARGIN_PX = 160;

/** The words of one list of a tab: its heading, the list's own name, „Dodaj” and the line it shows
 *  while empty. */
export interface ThingSection {
  readonly title: string;
  readonly label: string;
  /** The add button's words, and its tooltip and accessible name. */
  readonly add: string;
  readonly addTip: string;
  readonly none: string;
}

/** What a row shows: the name, a line of detail under it and the rules that use the thing. */
export interface ThingRowView {
  readonly name: string;
  readonly detail: string;
  readonly state: string;
}

export interface ThingListsDeps<Kind extends string> {
  readonly kinds: readonly Kind[];
  readonly sections: Readonly<Record<Kind, ThingSection>>;
  /** What row `id` of `kind` shows; asked only for the rows drawn. */
  readonly row: (kind: Kind, id: string) => ThingRowView;
  readonly choose: (id: string) => void;
  /** „Dodaj” of `kind`; `note` says beside it why nothing was made. */
  readonly add: (kind: Kind, note: Note) => void;
}

export interface ThingLists<Kind extends string> {
  readonly element: HTMLElement;
  /**
   * Show `ids` in the list of `kind`, `chosen` current and the list's tab stop where it is listed, and
   * „Dodaj” refused with `refusal` as its tooltip, or open with null. The rows in view are drawn anew.
   */
  show(kind: Kind, ids: readonly string[], chosen: string | null, refusal: string | null): void;
  /** Scroll row `id` into its list's view. */
  reveal(id: string): void;
  /** Put the keyboard on row `id`, scrolled into view; whether a list holds it. */
  focusRow(id: string): boolean;
  /** Put the keyboard on „Dodaj” of `kind`; `gently` leaves it where the author took it meanwhile. */
  focusAdd(kind: Kind, gently?: boolean): void;
  dispose(): void;
}

/** One list: its rows, the row the keyboard or the choice holds, and what is drawn of it. */
interface ListState {
  readonly box: HTMLElement;
  readonly count: HTMLElement;
  readonly scroller: HTMLElement;
  readonly rows: HTMLUListElement;
  readonly add: HTMLButtonElement;
  readonly empty: HTMLElement;
  ids: readonly string[];
  places: ReadonlyMap<string, number>;
  chosen: string | null;
  /** The row the keyboard stood on last, kept in the document while it is scrolled away. */
  focused: string | null;
  drawn: { readonly from: number; readonly to: number } | null;
}

/**
 * The lists of a tab of the Reguły stage (UI.md "Points, areas, groups, recipes"), one per kind, each
 * under its heading with „Dodaj” and the note a refused press says. Each list scrolls on its own, so a
 * long one never hides the next, and draws only the rows in its view and a margin, at a fixed height, so
 * tens of thousands of rows draw as fast as a few. A list is one tab stop: once the keyboard put the
 * focus there, the arrows, Home and End walk its rows and choose them.
 */
export function createThingLists<Kind extends string>(deps: ThingListsDeps<Kind>): ThingLists<Kind> {
  const root = element('div', 'editor-things__lists');
  setStyleVar(root, '--editor-things-row', `${THING_ROW_PX}px`);
  const lists = new Map<Kind, ListState>();
  /** The list that holds row `id`, its kind and the row's place in it. */
  const holder = (id: string) => {
    for (const [kind, list] of lists) {
      const at = list.places.get(id);
      if (at !== undefined) return { kind, list, at };
    }
    return undefined;
  };

  const rowButton = (kind: Kind, list: ListState, id: string, at: number): HTMLLIElement => {
    const view = deps.row(kind, id);
    const row = button('editor-things__row');
    row.dataset.id = id;
    const name = element('b', '');
    write(name, view.name);
    const detail = element('small', '');
    write(detail, view.detail);
    const state = element('span', 'editor-things__state');
    write(state, view.state);
    row.append(name, detail, state);
    setAttribute(row, 'aria-current', String(id === list.chosen));
    row.addEventListener('click', () => deps.choose(id));
    const item = element('li', 'editor-things__line');
    item.style.top = `${at * THING_ROW_PX}px`;
    item.setAttribute('aria-posinset', String(at + 1));
    item.setAttribute('aria-setsize', String(list.ids.length));
    item.append(row);
    return item;
  };

  /** Draw the rows of `list` in view, the tab stop and the row the keyboard is on among them;
   *  `always` draws when the same rows are in view. */
  const draw = (kind: Kind, list: ListState, always: boolean): void => {
    const top = list.scroller.scrollTop;
    const from = Math.max(0, Math.floor((top - DRAWN_MARGIN_PX) / THING_ROW_PX));
    const to = Math.min(
      list.ids.length,
      Math.ceil((top + list.scroller.clientHeight + DRAWN_MARGIN_PX) / THING_ROW_PX),
    );
    if (!always && list.drawn?.from === from && list.drawn.to === to) return;
    const keyboard = list.rows.contains(document.activeElement);
    list.drawn = { from, to };
    const stop = list.chosen !== null && list.places.has(list.chosen) ? list.chosen : (list.ids[0] ?? null);
    const shown = new Set<number>();
    for (let at = from; at < to; at++) shown.add(at);
    // The tab stop and the row the keyboard is on stay while they are scrolled away.
    for (const id of [stop, keyboard ? list.focused : null]) {
      const at = id === null ? undefined : list.places.get(id);
      if (at !== undefined) shown.add(at);
    }
    const lines = [...shown]
      .sort((a, b) => a - b)
      .flatMap((at) => {
        const id = list.ids[at];
        return id === undefined ? [] : [rowButton(kind, list, id, at)];
      });
    list.rows.replaceChildren(...lines);
    for (const row of list.rows.querySelectorAll<HTMLButtonElement>('.editor-things__row'))
      row.tabIndex = row.dataset.id === stop ? 0 : -1;
    if (keyboard && list.focused !== null) rowOf(list, list.focused)?.focus({ preventScroll: true });
  };

  const rowOf = (list: ListState, id: string): HTMLButtonElement | null =>
    [...list.rows.querySelectorAll<HTMLButtonElement>('.editor-things__row')].find(
      (row) => row.dataset.id === id,
    ) ?? null;

  /** Scroll so row `at` of `list` is wholly in view. */
  const bringIntoView = (list: ListState, at: number): void => {
    const top = at * THING_ROW_PX;
    const { scroller } = list;
    if (top < scroller.scrollTop) scroller.scrollTop = top;
    else if (top + THING_ROW_PX > scroller.scrollTop + scroller.clientHeight)
      scroller.scrollTop = top + THING_ROW_PX - scroller.clientHeight;
  };

  for (const kind of deps.kinds) {
    const said = deps.sections[kind];
    const box = element('section', 'editor-things__section');
    const head = element('div', 'editor-things__head');
    const title = element('h3', 'on-section editor-things__title');
    const count = element('span', 'editor-things__count');
    title.append(said.title, count);
    const add = button('on-button', GLYPH.plus);
    add.append(said.add);
    add.setAttribute('aria-label', said.addTip);
    const note = createNote();
    note.clearsOnLeaving(add);
    add.addEventListener('click', () => deps.add(kind, note));
    head.append(title, add);
    const scroller = element('div', 'editor-things__scroll');
    const rows = element('ul', 'editor-things__rows');
    rows.setAttribute('aria-label', said.label);
    scroller.append(rows);
    const empty = element('p', 'editor-note');
    write(empty, said.none);
    box.append(head, note.element, scroller, empty);
    root.append(box);
    const list: ListState = {
      box,
      count,
      scroller,
      rows,
      add,
      empty,
      ids: [],
      places: new Map(),
      chosen: null,
      focused: null,
      drawn: null,
    };
    lists.set(kind, list);
    scroller.addEventListener('scroll', () => draw(kind, list, false));
    rows.addEventListener('focusin', (event) => {
      if (event.target instanceof HTMLElement && event.target.dataset.id !== undefined)
        list.focused = event.target.dataset.id;
    });
    const keyboard = keyboardFocusWithin(rows);
    rows.addEventListener('keydown', (event) => {
      if (!keyboard(event)) return;
      const at = list.focused === null ? -1 : (list.places.get(list.focused) ?? -1);
      const page = Math.max(1, Math.floor(list.scroller.clientHeight / THING_ROW_PX));
      const next = list.ids[lineWalk(event.key, at, list.ids.length, page) ?? -1];
      if (next === undefined) return;
      event.preventDefault();
      deps.choose(next);
      focusRow(next);
    });
  }
  // A list that changes its height keeps its chosen row wholly in view.
  const resize = new ResizeObserver(() => {
    for (const [kind, list] of lists) {
      const at = list.chosen === null ? undefined : list.places.get(list.chosen);
      if (at !== undefined) bringIntoView(list, at);
      draw(kind, list, true);
    }
  });
  for (const list of lists.values()) resize.observe(list.scroller);

  function focusRow(id: string): boolean {
    const found = holder(id);
    if (found === undefined) return false;
    const { kind, list, at } = found;
    list.focused = id;
    bringIntoView(list, at);
    draw(kind, list, true);
    rowOf(list, id)?.focus({ preventScroll: true });
    return true;
  }

  return {
    element: root,
    show(kind, ids, chosen, refusal) {
      const list = lists.get(kind);
      if (list === undefined) return;
      if (ids !== list.ids) {
        // The row the keyboard stood on that went hands it to the row that takes its place.
        const was = list.focused === null ? undefined : list.places.get(list.focused);
        const places = new Map(ids.map((id, at) => [id, at]));
        if (was !== undefined && list.focused !== null && !places.has(list.focused))
          list.focused = ids[was] ?? ids[was - 1] ?? null;
        list.ids = ids;
        list.places = places;
        write(list.count, String(ids.length));
        setStyleVar(list.box, '--editor-things-rows', `${ids.length * THING_ROW_PX}px`);
      }
      list.chosen = chosen;
      setHidden(list.empty, ids.length > 0);
      setHidden(list.scroller, ids.length === 0);
      setAttribute(list.box, 'data-empty', String(ids.length === 0));
      // A refused „Dodaj” says why in its tooltip, and in the note a press says.
      setDisabled(list.add, refusal !== null);
      setTip(list.add, refusal ?? deps.sections[kind].addTip);
      draw(kind, list, true);
    },
    reveal(id) {
      const found = holder(id);
      if (found === undefined) return;
      bringIntoView(found.list, found.at);
      draw(found.kind, found.list, true);
    },
    focusRow,
    focusAdd(kind, gently = false) {
      const add = lists.get(kind)?.add;
      if (add === undefined) return;
      if (gently) focusBack(add);
      else add.focus();
    },
    dispose: () => resize.disconnect(),
  };
}
