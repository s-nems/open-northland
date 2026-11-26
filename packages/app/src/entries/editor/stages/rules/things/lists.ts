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
import { foldPhrase, phraseAt } from '../../../../../hud/dom/parts/name-search.js';
import { formatMessage } from '../../../../../i18n/index.js';
import { focusBack } from '../../../shell/armed.js';
import { keyboardFocusWithin, lineWalk } from '../../../shell/keys.js';
import { createNote, type Note } from '../../../shell/note.js';
import { createSearchField, type SearchFieldWords } from '../../../shell/search-field.js';
import { itemsInView, type ListLayout, layOut } from '../layout.js';

/** Design px of a row (a name over a line of detail), of a kind's heading and of the line a kind
 *  without things shows. Editor design values. */
const LINE_PX = { row: 48, heading: 34, none: 40 } as const;
/** Lines drawn beyond each edge of the view, in design px, so a scroll shows no gap before the next
 *  draw. */
const DRAWN_MARGIN_PX = 160;

/** The words of one kind of a tab: its heading, its add button with the button's tooltip and
 *  accessible name, and the line it shows while the map has none. */
export interface ThingSection {
  readonly title: string;
  readonly add: string;
  readonly addTip: string;
  readonly none: string;
}

/** The words of the list as a whole. */
export interface ThingListWords {
  /** The list's accessible name. */
  readonly label: string;
  readonly search: SearchFieldWords;
  readonly noMatch: string;
  /** A heading's count while the search hides some: `{shown}` of `{count}`. */
  readonly shownOf: string;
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
  readonly words: ThingListWords;
  /** What row `id` of `kind` shows; asked for the rows drawn, and for every row while the search has a
   *  phrase. */
  readonly row: (kind: Kind, id: string) => ThingRowView;
  readonly choose: (id: string) => void;
  /** „Dodaj” of `kind`; `note` says beside it why nothing was made. */
  readonly add: (kind: Kind, note: Note) => void;
}

/** The things of one kind the list shows, and why its „Dodaj” makes nothing now, or null. */
export interface ShownKind {
  readonly ids: readonly string[];
  readonly refusal: string | null;
}

export interface ThingLists<Kind extends string> {
  readonly element: HTMLElement;
  /** Show the things of every kind as `shown` gives them, `chosen` current and the list's tab stop
   *  where it is listed. The rows in view are drawn anew. */
  show(shown: (kind: Kind) => ShownKind, chosen: string | null): void;
  /** Scroll row `id` into the list's view. */
  reveal(id: string): void;
  /** Put the keyboard on row `id`, scrolled into view; whether the list shows it. */
  focusRow(id: string): boolean;
  /** Put the keyboard on „Dodaj” of `kind`; `gently` leaves it where the author took it meanwhile. */
  focusAdd(kind: Kind, gently?: boolean): void;
  dispose(): void;
}

/** A line of the list: a kind's heading with what it shows of how many, a thing's row, or the line of a
 *  kind without things. */
type Line<Kind extends string> =
  | { readonly kind: 'heading'; readonly of: Kind; readonly shown: number; readonly total: number }
  | { readonly kind: 'row'; readonly of: Kind; readonly id: string; readonly nth: number }
  | { readonly kind: 'none'; readonly of: Kind };

/**
 * The list of a tab of the Reguły stage (UI.md "Points, areas, groups, recipes"): one scrolling list of
 * every kind under its heading, a search over the names and the details over it, and beside the search
 * an add button per kind with the note a refused press says. Only the lines in view and a margin are in
 * the document, laid out at fixed heights, so tens of thousands of rows draw as fast as a few. The list
 * is one tab stop: once the keyboard put the focus there, the arrows, Home, End and the page keys walk
 * its rows and choose them.
 */
export function createThingLists<Kind extends string>(deps: ThingListsDeps<Kind>): ThingLists<Kind> {
  const { words } = deps;
  const root = element('div', 'editor-things__lists');
  setStyleVar(root, '--editor-things-row', `${LINE_PX.row}px`);
  setStyleVar(root, '--editor-things-heading', `${LINE_PX.heading}px`);
  setStyleVar(root, '--editor-things-none', `${LINE_PX.none}px`);
  const tools = element('div', 'editor-things__tools');
  const notes = element('div', 'editor-things__notes');
  const { element: field, input: search } = createSearchField(words.search, 'editor-things__search', () =>
    showLines(),
  );
  tools.append(field);
  const adds = new Map<Kind, HTMLButtonElement>();
  for (const kind of deps.kinds) {
    const said = deps.sections[kind];
    const add = button('on-button', GLYPH.plus);
    add.append(said.add);
    add.setAttribute('aria-label', said.addTip);
    const note = createNote();
    note.clearsOnLeaving(add);
    add.addEventListener('click', () => deps.add(kind, note));
    tools.append(add);
    notes.append(note.element);
    adds.set(kind, add);
  }
  const scroller = element('div', 'editor-things__scroll');
  const lines = element('ul', 'editor-things__rows');
  lines.setAttribute('aria-label', words.label);
  scroller.append(lines);
  const missed = element('p', 'editor-note');
  write(missed, words.noMatch);
  missed.hidden = true;
  root.append(tools, notes, scroller, missed);

  let shownKinds: ReadonlyMap<Kind, ShownKind> | null = null;
  let chosen: string | null = null;
  /** The row the keyboard stood on last, kept in the document while it is scrolled away. */
  let focused: string | null = null;
  let layout: ListLayout<Line<Kind>> = layOut<Line<Kind>>([], heightOf, isHeading);
  /** Each row's line and its place among the rows, by id. */
  let places = new Map<string, { readonly line: number; readonly nth: number }>();
  /** The rows the walk steps over, in list order. */
  let rows: readonly string[] = [];
  let drawn: { readonly from: number; readonly to: number } | null = null;
  /** The folded words of each kind's rows, made on the first search after the list was shown: a row's
   *  words can change while its list keeps its things, as a group's count of members. */
  let texts = new WeakMap<readonly string[], readonly string[]>();
  const textsOf = (kind: Kind, ids: readonly string[]): readonly string[] => {
    const known = texts.get(ids);
    if (known !== undefined) return known;
    const made = ids.map((id) => {
      const view = deps.row(kind, id);
      return foldPhrase(`${view.name}\n${view.detail}`);
    });
    texts.set(ids, made);
    return made;
  };

  /** The lines of every kind the search leaves; with a phrase a kind without a match is left out. */
  function linesOf(kinds: ReadonlyMap<Kind, ShownKind>, phrase: string): Line<Kind>[] {
    const made: Line<Kind>[] = [];
    let nth = 0;
    for (const kind of deps.kinds) {
      const ids = kinds.get(kind)?.ids ?? [];
      const words = phrase === '' ? null : textsOf(kind, ids);
      const kept = words === null ? ids : ids.filter((_, at) => phraseAt(words[at] ?? '', phrase) >= 0);
      if (words !== null && kept.length === 0) continue;
      made.push({ kind: 'heading', of: kind, shown: kept.length, total: ids.length });
      if (kept.length === 0) made.push({ kind: 'none', of: kind });
      for (const id of kept) made.push({ kind: 'row', of: kind, id, nth: nth++ });
    }
    return made;
  }

  /** Lay the lines out again from the things shown and the search, and draw them; the row the keyboard
   *  stood on that went hands it to the row that takes its place. */
  function showLines(): void {
    if (shownKinds === null) return;
    const phrase = foldPhrase(search.value.trim());
    const was = focused === null ? undefined : places.get(focused);
    layout = layOut(linesOf(shownKinds, phrase), heightOf, isHeading);
    places = new Map();
    const walked: string[] = [];
    for (const [at, line] of layout.items.entries()) {
      if (line.kind !== 'row') continue;
      places.set(line.id, { line: at, nth: line.nth });
      walked.push(line.id);
    }
    rows = walked;
    if (was !== undefined && focused !== null && !places.has(focused))
      focused = rows[was.nth] ?? rows[was.nth - 1] ?? null;
    setStyleVar(root, '--editor-things-height', `${layout.height}px`);
    const none = phrase !== '' && layout.items.length === 0;
    setHidden(missed, !none);
    setHidden(scroller, none);
    draw(true);
  }

  const headingLine = (line: Extract<Line<Kind>, { kind: 'heading' }>): HTMLElement => {
    const heading = element('h3', 'on-section editor-things__title');
    const count = element('span', 'editor-things__count');
    write(
      count,
      line.shown === line.total
        ? String(line.total)
        : formatMessage(words.shownOf, { shown: line.shown, count: line.total }),
    );
    heading.append(deps.sections[line.of].title, count);
    return heading;
  };
  const rowButton = (line: Extract<Line<Kind>, { kind: 'row' }>): HTMLButtonElement => {
    const view = deps.row(line.of, line.id);
    const row = button('editor-things__row');
    row.dataset.id = line.id;
    const name = element('b', '');
    write(name, view.name);
    const detail = element('small', '');
    write(detail, view.detail);
    const state = element('span', 'editor-things__state');
    write(state, view.state);
    row.append(name, detail, state);
    setAttribute(row, 'aria-current', String(line.id === chosen));
    row.addEventListener('click', () => deps.choose(line.id));
    return row;
  };
  const lineAt = (at: number): HTMLLIElement | null => {
    const line = layout.items[at];
    const top = layout.tops[at];
    if (line === undefined || top === undefined) return null;
    const item = element('li', `editor-things__line editor-things__line--${line.kind}`);
    item.style.top = `${top}px`;
    if (line.kind === 'heading') item.append(headingLine(line));
    else if (line.kind === 'row') {
      item.setAttribute('aria-posinset', String(line.nth + 1));
      item.setAttribute('aria-setsize', String(rows.length));
      item.append(rowButton(line));
    } else {
      const none = element('p', 'editor-note');
      write(none, deps.sections[line.of].none);
      item.append(none);
    }
    return item;
  };
  const rowOf = (id: string): HTMLButtonElement | null =>
    [...lines.querySelectorAll<HTMLButtonElement>('.editor-things__row')].find(
      (row) => row.dataset.id === id,
    ) ?? null;

  /** Draw the lines in view, the tab stop and the row the keyboard is on among them; `always` draws when
   *  the same lines are in view. */
  function draw(always: boolean): void {
    const range = itemsInView(layout, scroller.scrollTop, scroller.clientHeight, DRAWN_MARGIN_PX);
    if (!always && drawn?.from === range.from && drawn.to === range.to) return;
    const keyboard = lines.contains(document.activeElement);
    drawn = range;
    const stop = chosen !== null && places.has(chosen) ? chosen : (rows[0] ?? null);
    const shown = new Set<number>();
    for (let at = range.from; at < range.to; at++) shown.add(at);
    // The tab stop and the row the keyboard is on stay while they are scrolled away.
    for (const id of [stop, keyboard ? focused : null]) {
      const at = id === null ? undefined : places.get(id)?.line;
      if (at !== undefined) shown.add(at);
    }
    lines.replaceChildren(...[...shown].sort((a, b) => a - b).flatMap((at) => lineAt(at) ?? []));
    for (const row of lines.querySelectorAll<HTMLButtonElement>('.editor-things__row'))
      row.tabIndex = row.dataset.id === stop ? 0 : -1;
    if (keyboard && focused !== null) rowOf(focused)?.focus({ preventScroll: true });
  }

  /** Scroll so line `at` is wholly in view. */
  const bringIntoView = (at: number): void => {
    const top = layout.tops[at];
    const line = layout.items[at];
    if (top === undefined || line === undefined) return;
    const bottom = top + heightOf(line);
    if (top < scroller.scrollTop) scroller.scrollTop = top;
    else if (bottom > scroller.scrollTop + scroller.clientHeight)
      scroller.scrollTop = bottom - scroller.clientHeight;
  };

  function focusRow(id: string): boolean {
    const at = places.get(id)?.line;
    if (at === undefined) return false;
    focused = id;
    bringIntoView(at);
    draw(true);
    rowOf(id)?.focus({ preventScroll: true });
    return true;
  }

  scroller.addEventListener('scroll', () => draw(false));
  lines.addEventListener('focusin', (event) => {
    if (event.target instanceof HTMLElement && event.target.dataset.id !== undefined)
      focused = event.target.dataset.id;
  });
  const keyboard = keyboardFocusWithin(lines);
  lines.addEventListener('keydown', (event) => {
    if (!keyboard(event)) return;
    const at = focused === null ? -1 : (places.get(focused)?.nth ?? -1);
    const page = Math.max(1, Math.floor(scroller.clientHeight / LINE_PX.row));
    const next = rows[lineWalk(event.key, at, rows.length, page) ?? -1];
    if (next === undefined) return;
    event.preventDefault();
    deps.choose(next);
    focusRow(next);
  });
  // From the search the down arrow leads into the list, onto its tab stop.
  search.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowDown') return;
    const stop = chosen !== null && places.has(chosen) ? chosen : rows[0];
    if (stop === undefined) return;
    event.preventDefault();
    focusRow(stop);
  });
  // A list that changes its height keeps its chosen row wholly in view.
  const resize = new ResizeObserver(() => {
    const at = chosen === null ? undefined : places.get(chosen)?.line;
    if (at !== undefined) bringIntoView(at);
    draw(true);
  });
  resize.observe(scroller);

  return {
    element: root,
    show(shown, now) {
      const was = shownKinds;
      texts = new WeakMap();
      const kinds = new Map(deps.kinds.map((kind) => [kind, shown(kind)]));
      chosen = now;
      for (const [kind, { refusal }] of kinds) {
        const add = adds.get(kind);
        if (add === undefined) continue;
        // A refused „Dodaj” says why in its tooltip, and in the note a press says.
        setDisabled(add, refusal !== null);
        setTip(add, refusal ?? deps.sections[kind].addTip);
      }
      shownKinds = kinds;
      if (was === null || deps.kinds.some((kind) => was.get(kind)?.ids !== kinds.get(kind)?.ids)) showLines();
      else draw(true);
    },
    reveal(id) {
      const at = places.get(id)?.line;
      if (at === undefined) return;
      bringIntoView(at);
      draw(true);
    },
    focusRow,
    focusAdd(kind, gently = false) {
      const add = adds.get(kind);
      if (add === undefined) return;
      if (gently) focusBack(add);
      else add.focus();
    },
    dispose: () => resize.disconnect(),
  };
}

function heightOf(line: { readonly kind: keyof typeof LINE_PX }): number {
  return LINE_PX[line.kind];
}

function isHeading(line: { readonly kind: string }): boolean {
  return line.kind === 'heading';
}
