import { GLYPH } from '../../../../hud/dom/icons.js';
import { button, element, setAttribute, setChildren, setTip, write } from '../../../../hud/dom/parts/dom.js';
import { pictureSlot } from '../../../../hud/dom/static-picture.js';
import { type GridLines, rovingGrid } from '../../../controls/grid.js';

/** The fewest tiles to a line, which the narrowest panel shows; a wider one fits more (objects.css). */
const LEAST_TILES_PER_LINE = 3;

/** Tiles under a heading; a null heading shows none. */
export interface TileGroup<Entry> {
  readonly heading: string | null;
  readonly entries: readonly Entry[];
}

/** How an entry shows as a tile: its label, its tooltip, the marks in its corner and its picture,
 *  drawn into `image`; false where it has none to draw. */
export interface TileLook<Entry> {
  label(entry: Entry): string;
  tip(entry: Entry): string;
  marks(entry: Entry): readonly HTMLElement[];
  paint(entry: Entry, image: HTMLImageElement): Promise<boolean>;
}

export interface CatalogueTiles<Entry> {
  readonly element: HTMLElement;
  /** Show `groups` as tiles, those that show what is `chosen` pressed while the tool is `armed`; `empty`
   *  in place of tiles when there are none. */
  show(
    groups: readonly TileGroup<Entry>[],
    chosen: (entry: Entry) => boolean,
    armed: boolean,
    empty: string,
  ): void;
  /** Draw `entry`'s tile anew from its look: its label, its tooltip and its picture. */
  redraw(entry: Entry): void;
  /** Hand the keyboard to the first tile shown; false when none is. */
  focusFirst(): boolean;
  /** Scroll `entry`'s tile into view. */
  reveal(entry: Entry): void;
  /** Scroll the list to `top` px from its top. */
  scrollTo(top: number): void;
  dispose(): void;
}

/** A heading's tiles: the group's element, its grid and a tile of its own for each entry it showed. */
interface GroupView<Entry> {
  readonly element: HTMLElement;
  readonly grid: HTMLElement;
  readonly tiles: Map<Entry, HTMLButtonElement>;
}

/** `shown` in order among `parent`'s children, moving only a node out of its place; the other children
 *  stay where they are, hidden. */
function placeInOrder(parent: HTMLElement, shown: readonly HTMLElement[]): void {
  const wanted = new Set<Node>(shown);
  let next = parent.firstChild;
  for (const node of shown) {
    while (next !== null && next !== node && !wanted.has(next)) next = next.nextSibling;
    if (next === node) next = node.nextSibling;
    else parent.insertBefore(node, next);
  }
}

/**
 * The catalogue's tiles, a thumbnail and a label each, as many to a line as the panel's width fits
 * under their headings, one tab
 * stop with Home and End on the first and the last tile and Page Up and Page Down a view of lines at a
 * time. A group is made once per heading and kept for the session with its tiles, hidden while
 * another list shows, and a tile's picture is drawn the first time it scrolls into view; an entry
 * without one shows a star.
 */
export function createCatalogueTiles<Entry>(
  label: string,
  look: TileLook<Entry>,
  onChoose: (entry: Entry) => void,
): CatalogueTiles<Entry> {
  const root = element('div', 'editor-objects__catalogue');
  const list = element('div', 'editor-objects__list');
  list.setAttribute('role', 'listbox');
  list.setAttribute('aria-label', label);
  const none = element('p', 'editor-note editor-objects__none');
  root.append(list, none);
  const entryOf = new Map<Element, Entry>();
  /** Every group shown so far, by its heading and the heading's repeat within one list. */
  const groupViews = new Map<string, GroupView<Entry>>();
  /** The groups shown, in order. */
  let viewsShown: GroupView<Entry>[] = [];
  /** The tiles shown, group by group. */
  let groupsShown: HTMLButtonElement[][] = [];
  /** Tiles to a line now: the tracks the layout gave a group's grid, which grow with the panel. */
  const tilesPerLine = (): number => {
    const grid = viewsShown[0]?.grid;
    const tracks = grid ? getComputedStyle(grid).gridTemplateColumns.split(' ').filter(Boolean).length : 0;
    return Math.max(LEAST_TILES_PER_LINE, tracks);
  };
  /** The tiles shown, line by line under their headings. */
  const linesNow = (): HTMLButtonElement[][] => {
    const perLine = tilesPerLine();
    const lines: HTMLButtonElement[][] = [];
    for (const shown of groupsShown)
      for (let at = 0; at < shown.length; at += perLine) lines.push(shown.slice(at, at + perLine));
    return lines;
  };
  const lifetime = new AbortController();
  /** Whether tiles lie past the list's lower edge, which a shade along that edge says. */
  const markMore = (): void => {
    root.toggleAttribute('data-more', root.scrollTop + root.clientHeight < root.scrollHeight - 1);
  };
  root.addEventListener('scroll', markMore, { passive: true, signal: lifetime.signal });
  window.addEventListener('resize', markMore, { signal: lifetime.signal });

  const observer = new IntersectionObserver(
    (seen) => {
      for (const { target, isIntersecting } of seen) {
        const entry = entryOf.get(target);
        if (!isIntersecting || entry === undefined) continue;
        observer.unobserve(target);
        const image = target.querySelector('img');
        if (image === null) continue;
        void look.paint(entry, image).then((drawn) => {
          if (!drawn) image.replaceWith(element('span', 'editor-objects__blank', GLYPH.star));
        });
      }
    },
    { root },
  );
  /** A tile's face: its picture, drawn once it scrolls into view, its label, its marks and its tooltip. */
  const face = (tile: HTMLButtonElement, entry: Entry): void => {
    const label = element('span', 'editor-objects__label');
    write(label, look.label(entry));
    setChildren(tile, [pictureSlot(), label, ...look.marks(entry)]);
    setTip(tile, look.tip(entry));
  };
  const tileOf = (view: GroupView<Entry>, entry: Entry): HTMLButtonElement => {
    const known = view.tiles.get(entry);
    if (known !== undefined) return known;
    const tile = button('editor-objects__tile');
    tile.setAttribute('role', 'option');
    face(tile, entry);
    tile.addEventListener('click', () => onChoose(entry));
    tile.addEventListener('focus', () => tile.scrollIntoView({ block: 'nearest' }));
    view.tiles.set(entry, tile);
    entryOf.set(tile, entry);
    observer.observe(tile);
    return tile;
  };
  const viewOf = (key: string, heading: string | null): GroupView<Entry> => {
    const known = groupViews.get(key);
    if (known !== undefined) return known;
    const group = element('div', 'editor-objects__group');
    const grid = element('div', 'editor-objects__tiles');
    if (heading !== null) {
      const title = element('h3', 'editor-objects__heading');
      write(title, heading);
      group.append(title);
    }
    group.append(grid);
    const view: GroupView<Entry> = { element: group, grid, tiles: new Map() };
    groupViews.set(key, view);
    return view;
  };
  const flat = (): HTMLButtonElement[] => groupsShown.flat();
  const roving = rovingGrid(list, (): GridLines => linesNow(), flat);
  /** Lines a view of the list holds, for Page Up and Page Down. */
  const linesInView = (): number => {
    const tile = flat()[0];
    return tile === undefined ? 1 : Math.max(1, Math.floor(root.clientHeight / tile.offsetHeight));
  };
  // Before the grid's own walk: Home and End go to the first and the last tile, the pages by a view.
  list.addEventListener(
    'keydown',
    (event) => {
      const shown = flat();
      const at = shown.indexOf(event.target as HTMLButtonElement);
      if (at < 0 || event.ctrlKey || event.metaKey) return;
      const page = linesInView() * tilesPerLine();
      const to =
        event.key === 'Home'
          ? 0
          : event.key === 'End'
            ? shown.length - 1
            : event.key === 'PageDown'
              ? Math.min(shown.length - 1, at + page)
              : event.key === 'PageUp'
                ? Math.max(0, at - page)
                : null;
      const target = to === null ? undefined : shown[to];
      if (target === undefined) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      for (const tile of shown) tile.tabIndex = tile === target ? 0 : -1;
      target.focus();
    },
    { capture: true },
  );

  return {
    element: root,
    show(groups, chosen, armed, empty) {
      // Before the tiles move into their new lines, which takes the keyboard from a moved tile.
      const focused = document.activeElement;
      const views: GroupView<Entry>[] = [];
      groupsShown = [];
      /** How often each heading came so far in this show. */
      const seen = new Map<string, number>();
      for (const { heading, entries } of groups) {
        if (entries.length === 0) continue;
        // A group kept by its heading, so tiles that stay are not moved, also as the groups above it come
        // and go: moving the clicked one out would lay the list out half empty, which scrolls it, and a
        // moved tile is laid out anew.
        const named = heading ?? '';
        const repeat = seen.get(named) ?? 0;
        seen.set(named, repeat + 1);
        const view = viewOf(`${repeat} ${named}`, heading);
        const shown = entries.map((entry) => tileOf(view, entry));
        setChildren(view.grid, shown);
        for (const [at, tile] of shown.entries()) {
          const entry = entries[at];
          if (entry !== undefined) setAttribute(tile, 'aria-selected', String(chosen(entry)));
        }
        views.push(view);
        groupsShown.push(shown);
      }
      const showing = new Set(views);
      for (const view of viewsShown) if (!showing.has(view)) view.element.hidden = true;
      placeInOrder(
        list,
        views.map((view) => view.element),
      );
      for (const view of views) view.element.hidden = false;
      viewsShown = views;
      if (focused instanceof HTMLElement && list.contains(focused)) {
        const stays = views.some((view) => view.element.contains(focused));
        if (!stays) focused.blur();
        else if (focused !== document.activeElement) focused.focus({ preventScroll: true });
      }
      root.dataset.armed = String(armed);
      write(none, empty);
      none.hidden = groupsShown.length > 0;
      list.hidden = groupsShown.length === 0;
      roving.rest();
      // Once the options under the list took their height for what is shown now.
      window.setTimeout(markMore, 0);
    },
    redraw(entry) {
      for (const view of groupViews.values()) {
        const tile = view.tiles.get(entry);
        if (tile === undefined) continue;
        face(tile, entry);
        observer.unobserve(tile);
        observer.observe(tile);
      }
    },
    focusFirst() {
      const first = flat()[0];
      first?.focus();
      return first !== undefined;
    },
    reveal(entry) {
      for (const view of viewsShown) view.tiles.get(entry)?.scrollIntoView({ block: 'nearest' });
    },
    scrollTo(top) {
      root.scrollTop = top;
      markMore();
    },
    dispose() {
      observer.disconnect();
      lifetime.abort();
    },
  };
}
