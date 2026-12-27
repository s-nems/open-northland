import { GLYPH } from '@open-northland/ui/icons';
import { button, element, setAttribute, setChildren, setTip, write } from '@open-northland/ui/parts/dom';
import { pictureSlot } from '@open-northland/ui/static-picture';
import { type GridLines, rovingGrid } from '../../../controls/grid.js';

/** The fewest tiles to a line, which the narrowest panel shows; a wider one fits more (objects.css). */
const LEAST_TILES_PER_LINE = 3;
/** The tiles a changed list lays out at once, more than the tallest panel shows, and those every frame
 *  after adds until the list is whole: a search's first letter finds hundreds. Editor design values. */
const FIRST_TILES = 60;
const TILES_PER_FRAME = 40;
/** The pictures drawn a frame, each on this thread: a list scrolled or opened brings a view of them at
 *  once. An editor design value. */
const PICTURES_PER_FRAME = 6;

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

/** A group the list holds: its view, all its entries, and the tiles of the first of them, laid out so far. */
interface ListedGroup<Entry> {
  readonly view: GroupView<Entry>;
  readonly entries: readonly Entry[];
  tiles: readonly HTMLButtonElement[];
}

/** How many of the first `entries` the grid of `view` still holds in place, laid out as they stand. */
function keptTiles<Entry>(view: GroupView<Entry>, entries: readonly Entry[]): number {
  let laid = view.grid.firstElementChild;
  let kept = 0;
  for (const entry of entries) {
    if (laid === null || view.tiles.get(entry) !== laid) break;
    laid = laid.nextElementSibling;
    kept++;
  }
  return kept;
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
 * without one shows a star. A changed list shows its first tiles at once and grows at its end a few a
 * frame; a key that walks it makes it whole.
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
  /** The groups the list holds, in order. */
  let listed: readonly ListedGroup<Entry>[] = [];
  /** Whether an entry's tile shows what is chosen, as the last show said. */
  let isChosen: (entry: Entry) => boolean = () => false;
  /** The frame that adds the next tiles, null once the list is whole. */
  let growing: number | null = null;
  /** The tiles down to the list's lower edge where the author scrolled it, 0 at its top: a new list lays
   *  out as many at once, so it stays where it was scrolled. */
  let scrolledPast = 0;
  /** The groups with tiles laid out. */
  const groupsShown = (): ListedGroup<Entry>[] => listed.filter(({ tiles }) => tiles.length > 0);
  /** Tiles to a line now: the tracks the layout gave a group's grid, which grow with the panel. */
  const tilesPerLine = (): number => {
    const grid = listed[0]?.view.grid;
    const tracks = grid ? getComputedStyle(grid).gridTemplateColumns.split(' ').filter(Boolean).length : 0;
    return Math.max(LEAST_TILES_PER_LINE, tracks);
  };
  /** The tiles shown, line by line under their headings. */
  const linesNow = (): HTMLButtonElement[][] => {
    const perLine = tilesPerLine();
    const lines: HTMLButtonElement[][] = [];
    for (const { tiles } of listed)
      for (let at = 0; at < tiles.length; at += perLine) lines.push(tiles.slice(at, at + perLine));
    return lines;
  };
  const lifetime = new AbortController();
  /** Whether tiles lie past the list's lower edge, which a shade along that edge says. */
  const markMore = (): void => {
    root.toggleAttribute('data-more', root.scrollTop + root.clientHeight < root.scrollHeight - 1);
  };
  root.addEventListener(
    'scroll',
    () => {
      markMore();
      const { scrollTop, clientHeight, scrollHeight } = root;
      scrolledPast =
        scrollTop === 0 ? 0 : Math.ceil(((scrollTop + clientHeight) / scrollHeight) * flat().length);
    },
    { passive: true, signal: lifetime.signal },
  );
  window.addEventListener('resize', markMore, { signal: lifetime.signal });

  /** The tiles whose picture is still to draw, in the order they came: those in view, then those that left
   *  it before their turn, whose picture stands when the author comes back to them. */
  const inView = new Set<Element>();
  const passed = new Set<Element>();
  let painting: number | null = null;
  const paint = (tile: Element): void => {
    const entry = entryOf.get(tile);
    const image = tile.querySelector('img');
    if (entry === undefined || image === null) return;
    void look.paint(entry, image).then((drawn) => {
      if (!drawn) image.replaceWith(element('span', 'editor-objects__blank', GLYPH.star));
    });
  };
  const paintNext = (): void => {
    painting = null;
    for (const tile of [...inView, ...passed].slice(0, PICTURES_PER_FRAME)) {
      inView.delete(tile);
      passed.delete(tile);
      // One out of the document draws when it shows again: a good's icon is laid into a connected frame.
      if (!tile.isConnected) continue;
      observer.unobserve(tile);
      paint(tile);
    }
    if (inView.size + passed.size > 0) painting = requestAnimationFrame(paintNext);
  };
  const observer = new IntersectionObserver(
    (seen) => {
      for (const { target, isIntersecting } of seen) {
        if (isIntersecting) {
          passed.delete(target);
          inView.add(target);
        } else if (inView.delete(target)) passed.add(target);
      }
      if (painting === null && inView.size > 0) paintNext();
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
  const flat = (): HTMLButtonElement[] => listed.flatMap(({ tiles }) => tiles);
  const roving = rovingGrid(list, (): GridLines => linesNow(), flat);
  /** Lines a view of the list holds, for Page Up and Page Down. */
  const linesInView = (): number => {
    const tile = flat()[0];
    return tile === undefined ? 1 : Math.max(1, Math.floor(root.clientHeight / tile.offsetHeight));
  };
  /** Lays out `room` more tiles at the list's end, beside those a group's grid still holds in place. */
  const grow = (room: number): void => {
    let left = room;
    for (const group of listed) {
      const { view, entries } = group;
      if (group.tiles.length === entries.length) continue;
      const kept = keptTiles(view, entries);
      const count = Math.min(entries.length, kept + left);
      if (count === 0) return;
      left -= count - kept;
      const tiles = entries.slice(0, count).map((entry) => {
        const tile = tileOf(view, entry);
        setAttribute(tile, 'aria-selected', String(isChosen(entry)));
        return tile;
      });
      setChildren(view.grid, tiles);
      group.tiles = tiles;
      if (count < entries.length) return;
    }
  };
  /** Shows `room` more tiles now and the rest a few a frame. */
  const lay = (room: number): void => {
    grow(room);
    // The groups still without tiles take their places too: one moved later would take the keyboard from it.
    placeInOrder(
      list,
      listed.map(({ view }) => view.element),
    );
    for (const { view, tiles } of listed) view.element.hidden = tiles.length === 0;
    roving.rest();
    const whole = listed.every(({ tiles, entries }) => tiles.length === entries.length);
    growing = whole ? null : requestAnimationFrame(() => lay(TILES_PER_FRAME));
    // Once the options under the list took their height for what is shown now.
    if (whole) window.setTimeout(markMore, 0);
  };
  const stopGrowing = (): void => {
    if (growing !== null) cancelAnimationFrame(growing);
    growing = null;
  };
  /** Lays out the tiles still to come at once. */
  const layRest = (): void => {
    if (growing === null) return;
    stopGrowing();
    lay(Number.POSITIVE_INFINITY);
  };
  // Before the grid's own walk: Home and End go to the first and the last tile, the pages by a view.
  list.addEventListener(
    'keydown',
    (event) => {
      layRest();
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
      const before = groupsShown();
      stopGrowing();
      isChosen = chosen;
      /** How often each heading came so far in this show. */
      const seen = new Map<string, number>();
      listed = groups.flatMap(({ heading, entries }) => {
        if (entries.length === 0) return [];
        // A group kept by its heading, so tiles that stay are not moved, also as the groups above it come
        // and go: moving the clicked one out would lay the list out half empty, which scrolls it, and a
        // moved tile is laid out anew.
        const named = heading ?? '';
        const repeat = seen.get(named) ?? 0;
        seen.set(named, repeat + 1);
        return [{ view: viewOf(`${repeat} ${named}`, heading), entries, tiles: [] }];
      });
      lay(Math.max(FIRST_TILES, scrolledPast));
      if (growing !== null) window.setTimeout(markMore, 0);
      const showing = new Set(groupsShown().map(({ view }) => view));
      for (const { view } of before) if (!showing.has(view)) view.element.hidden = true;
      if (focused instanceof HTMLElement && list.contains(focused)) {
        const stays = [...showing].some((view) => view.element.contains(focused));
        if (!stays) focused.blur();
        else if (focused !== document.activeElement) focused.focus({ preventScroll: true });
      }
      root.dataset.armed = String(armed);
      write(none, empty);
      none.hidden = listed.length > 0;
      list.hidden = listed.length === 0;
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
      if (listed.some(({ entries, tiles }) => entries.indexOf(entry) >= tiles.length)) layRest();
      for (const { view, entries } of listed)
        if (entries.includes(entry)) view.tiles.get(entry)?.scrollIntoView({ block: 'nearest' });
    },
    scrollTo(top) {
      // A list already at its top is left alone: a write of its scroll lays the page out.
      if (top === 0 && scrolledPast === 0) return;
      root.scrollTop = top;
      if (top === 0) scrolledPast = 0;
      markMore();
    },
    dispose() {
      stopGrowing();
      if (painting !== null) cancelAnimationFrame(painting);
      observer.disconnect();
      lifetime.abort();
    },
  };
}
