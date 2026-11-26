import type { MapObjectSprite } from '@open-northland/render';
import { GLYPH } from '../../../../hud/dom/icons.js';
import { button, element, setAttribute, setChildren, setTip, write } from '../../../../hud/dom/parts/dom.js';
import { pictureSlot } from '../../../../hud/dom/static-picture.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../i18n/index.js';
import { type GridLines, rovingGrid } from '../../shell/grid.js';
import { type CatalogueEntry, pictureOf } from './catalogue.js';
import { createObjectThumbs } from './thumbs.js';

/** Tiles to a line (UI.md "Catalogue"). */
const TILES_PER_LINE = 3;
/** The corner mark of a kind the game draws with another kind's picture. */
const ALIKE_MARK = '≈';

/** Tiles under a heading; a null heading shows none. */
export interface TileGroup {
  readonly heading: string | null;
  readonly entries: readonly CatalogueEntry[];
}

export interface CatalogueTiles {
  readonly element: HTMLElement;
  /** Show `groups` as tiles, `chosen` pressed while the tool is `armed`; `empty` in place of tiles
   *  when there are none. */
  show(groups: readonly TileGroup[], chosen: CatalogueEntry, armed: boolean, empty: string): void;
  /** Hand the keyboard to the first tile shown; false when none is. */
  focusFirst(): boolean;
  /** Scroll `entry`'s tile into view. */
  reveal(entry: CatalogueEntry): void;
  /** Scroll the list to its top. */
  top(): void;
  dispose(): void;
}

/**
 * The catalogue's tiles, a thumbnail and a label each, three to a line under their headings, one tab
 * stop with Home and End on the first and the last tile and Page Up and Page Down a view of lines at a
 * time. A tile is made once and kept for the session, and its picture is drawn the first time it
 * scrolls into view from the sprite the map's loader gives the kind; a kind that draws nothing shows a
 * star. A rock shows its size.
 */
export function createCatalogueTiles(
  words: EditorMessages['objects'],
  sprite: (name: string, level: number) => Promise<MapObjectSprite | null>,
  onChoose: (entry: CatalogueEntry) => void,
): CatalogueTiles {
  const root = element('div', 'editor-objects__catalogue');
  const list = element('div', 'editor-objects__list');
  list.setAttribute('role', 'listbox');
  list.setAttribute('aria-label', words.catalogue);
  const none = element('p', 'editor-note editor-objects__none');
  root.append(list, none);
  const thumbs = createObjectThumbs();
  const tiles = new Map<CatalogueEntry, HTMLButtonElement>();
  const entryOf = new Map<Element, CatalogueEntry>();
  const headings = new Map<string, HTMLElement>();
  /** The tiles shown, line by line under their headings. */
  let lines: HTMLButtonElement[][] = [];

  const observer = new IntersectionObserver(
    (seen) => {
      for (const { target, isIntersecting } of seen) {
        const entry = entryOf.get(target);
        if (!isIntersecting || entry === undefined) continue;
        observer.unobserve(target);
        const image = target.querySelector('img');
        const picture = pictureOf(entry);
        const blank = (): void => image?.replaceWith(element('span', 'editor-objects__blank', GLYPH.star));
        if (picture === null) blank();
        else
          void sprite(picture.name, picture.level).then((drawn) => {
            if (image === null || thumbs.paint(image, `${picture.name}:${picture.level}`, drawn)) return;
            blank();
          });
      }
    },
    { root },
  );
  const tileOf = (entry: CatalogueEntry): HTMLButtonElement => {
    const known = tiles.get(entry);
    if (known !== undefined) return known;
    const tile = button('editor-objects__tile');
    tile.setAttribute('role', 'option');
    const label = element('span', 'editor-objects__label');
    write(label, entry.label);
    tile.append(pictureSlot(), label);
    let tip =
      entry.thing === 'landscape'
        ? formatMessage(words.tileTip, { name: entry.label, graphic: entry.kind.name })
        : entry.label;
    if (entry.thing === 'landscape' && entry.size !== null) {
      const size = words.sizes[entry.size];
      const mark = element('span', 'editor-objects__size');
      write(mark, size.mark);
      tile.append(mark);
      tip = `${tip} · ${formatMessage(words.sizeTip, { size: size.tip })}`;
    }
    if (entry.thing === 'landscape' && entry.alike !== null) {
      // The game draws it with another kind's picture: the tile says so, so it is not taken for that kind.
      const mark = element('span', 'editor-objects__alike');
      write(mark, ALIKE_MARK);
      tile.append(mark);
      tip = `${tip} · ${formatMessage(words.alikeTip, { kind: entry.alike })}`;
    }
    setTip(tile, tip);
    tile.addEventListener('click', () => onChoose(entry));
    tile.addEventListener('focus', () => tile.scrollIntoView({ block: 'nearest' }));
    tiles.set(entry, tile);
    entryOf.set(tile, entry);
    observer.observe(tile);
    return tile;
  };
  const headingOf = (text: string): HTMLElement => {
    const known = headings.get(text);
    if (known !== undefined) return known;
    const heading = element('h3', 'editor-objects__heading');
    write(heading, text);
    headings.set(text, heading);
    return heading;
  };
  const roving = rovingGrid(list, (): GridLines => lines);
  const flat = (): HTMLButtonElement[] => lines.flat();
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
      const page = linesInView() * TILES_PER_LINE;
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
      const nodes: HTMLElement[] = [];
      lines = [];
      for (const { heading, entries } of groups) {
        if (entries.length === 0) continue;
        if (heading !== null) nodes.push(headingOf(heading));
        const grid = element('div', 'editor-objects__tiles');
        const shown = entries.map(tileOf);
        for (let at = 0; at < shown.length; at += TILES_PER_LINE)
          lines.push(shown.slice(at, at + TILES_PER_LINE));
        setChildren(grid, shown);
        nodes.push(grid);
      }
      setChildren(list, nodes);
      if (focused instanceof HTMLElement && focused !== document.activeElement && list.contains(focused))
        focused.focus({ preventScroll: true });
      for (const [entry, tile] of tiles) setAttribute(tile, 'aria-selected', String(entry === chosen));
      root.dataset.armed = String(armed);
      write(none, empty);
      none.hidden = lines.length > 0;
      list.hidden = lines.length === 0;
      roving.rest();
    },
    focusFirst() {
      const first = flat()[0];
      first?.focus();
      return first !== undefined;
    },
    reveal(entry) {
      tiles.get(entry)?.scrollIntoView({ block: 'nearest' });
    },
    top() {
      root.scrollTop = 0;
    },
    dispose: () => observer.disconnect(),
  };
}
