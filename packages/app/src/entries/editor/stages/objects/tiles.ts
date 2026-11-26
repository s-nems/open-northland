import type { MapObjectSprite } from '@open-northland/render';
import { button, element, setAttribute, setChildren, setTip, write } from '../../../../hud/dom/parts/dom.js';
import { pictureSlot } from '../../../../hud/dom/static-picture.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../i18n/index.js';
import { type GridLines, rovingGrid } from '../../shell/grid.js';
import { type CatalogueEntry, defaultLevel } from './catalogue.js';
import { createObjectThumbs } from './thumbs.js';

/** Tiles to a line (UI.md "Catalogue"). */
const TILES_PER_LINE = 3;

export interface CatalogueTiles {
  readonly element: HTMLElement;
  /** Show `entries` as tiles, `chosen` pressed; a message in place of tiles when there are none. */
  show(entries: readonly CatalogueEntry[], chosen: CatalogueEntry, empty: string): void;
  dispose(): void;
}

/**
 * The catalogue's tiles, a thumbnail and a label each, three to a line and one tab stop. A tile is made
 * once and kept for the session, and its picture is drawn the first time it scrolls into view, from the
 * sprite the map's loader gives the kind.
 */
export function createCatalogueTiles(
  words: EditorMessages['objects'],
  sprite: (name: string, level: number) => Promise<MapObjectSprite | null>,
  onChoose: (entry: CatalogueEntry) => void,
): CatalogueTiles {
  const root = element('div', 'editor-objects__catalogue');
  const grid = element('div', 'editor-objects__tiles');
  grid.setAttribute('role', 'listbox');
  grid.setAttribute('aria-label', words.catalogue);
  const none = element('p', 'editor-note editor-objects__none');
  root.append(grid, none);
  const thumbs = createObjectThumbs();
  const tiles = new Map<CatalogueEntry, HTMLButtonElement>();
  const entryOf = new Map<Element, CatalogueEntry>();
  let shown: readonly HTMLButtonElement[] = [];

  const observer = new IntersectionObserver(
    (seen) => {
      for (const { target, isIntersecting } of seen) {
        const entry = entryOf.get(target);
        if (!isIntersecting || entry === undefined) continue;
        observer.unobserve(target);
        const image = target.querySelector('img');
        const level = defaultLevel(entry);
        void sprite(entry.kind.name, level).then((drawn) => {
          if (image !== null) thumbs.paint(image, `${entry.kind.name}:${level}`, drawn);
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
    setTip(
      tile,
      formatMessage(words.tileTip, { name: entry.gameName ?? entry.label, graphic: entry.kind.name }),
    );
    tile.addEventListener('click', () => onChoose(entry));
    tiles.set(entry, tile);
    entryOf.set(tile, entry);
    observer.observe(tile);
    return tile;
  };
  const lines = (): GridLines => {
    const out: HTMLElement[][] = [];
    for (let at = 0; at < shown.length; at += TILES_PER_LINE) out.push(shown.slice(at, at + TILES_PER_LINE));
    return out;
  };
  const roving = rovingGrid(grid, lines);

  return {
    element: root,
    show(entries, chosen, empty) {
      shown = entries.map(tileOf);
      setChildren(grid, shown);
      for (const [entry, tile] of tiles) setAttribute(tile, 'aria-selected', String(entry === chosen));
      write(none, empty);
      none.hidden = entries.length > 0;
      grid.hidden = entries.length === 0;
      roving.rest();
    },
    dispose: () => observer.disconnect(),
  };
}
