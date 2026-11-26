import type { EditorTerrain } from '@open-northland/editor/model';
import { type Cell, type CellFix, SHADE_RANGE, type TransitionVariant } from '@open-northland/editor/terrain';
import { cellNode } from '@open-northland/render/data';
import { button, element, setAttribute, setHidden, setTip, write } from '../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { bcp47Tag, formatMessage } from '../../../../i18n/index.js';
import { type GridPlace, gridWalk, keyboardFocusWithin } from '../../shell/keys.js';
import { coveredCorners } from './cell-corners.js';
import { type CellPictures, PICTURE_PX } from './cell-picture.js';
import { createSlider } from './slider.js';

/** The variants four to a row, each pair of corners with its two records side by side, and the rows
 *  in pairs of corners that complement each other: one corner and the other three, the two diagonals.
 *  Editor design values. */
const VARIANT_COLUMNS = 4;
const PAIR_ORDER = [5, 2, 3, 0, 1, 4] as const;

export const sameVariant = (a: TransitionVariant | null, b: TransitionVariant): boolean =>
  a !== null && a.record === b.record && a.pair === b.pair;

export interface FixPanelEvents {
  readonly pick: (variant: TransitionVariant) => void;
  /** „Cień zbocza” moved to `value`. */
  readonly shade: (value: number) => void;
  /** The author let go of „Cień zbocza”, or a run of its keys ended. */
  readonly shaded: () => void;
  readonly restore: () => void;
}

export interface FixPanel {
  readonly element: HTMLElement;
  /** Show the cell `at` as `fix` reads it, or with neither the panel's first words; the variants'
   *  pictures are drawn anew where `pictures` or where the variants are others. */
  show(at: Cell | null, fix: CellFix | null, pictures: boolean): void;
}

/**
 * The options of „Popraw pole” (UI.md "Teren"): what the chosen cell holds, its twelve variants as
 * pictures of the cell on the map, „Cień zbocza” and „Przywróć dobór automatyczny”.
 */
export function createFixPanel(
  words: EditorMessages['terrain']['fix'],
  terrain: EditorTerrain,
  pictures: CellPictures,
  events: FixPanelEvents,
): FixPanel {
  const root = element('div', 'editor-terrain__section editor-fix');
  const state = element('p', 'editor-note');
  state.setAttribute('aria-live', 'polite');
  const label = element('h4', 'editor-terrain__label');
  write(label, words.variants);
  const grid = element('div', 'editor-fix__variants');
  grid.setAttribute('role', 'group');
  grid.setAttribute('aria-label', words.variants);
  grid.style.setProperty('--editor-fix-columns', String(VARIANT_COLUMNS));
  const none = element('p', 'editor-note');
  write(none, words.noVariants);
  const shade = createSlider(
    words.shade,
    formatMessage(words.shadeTip, SHADE_RANGE),
    { least: SHADE_RANGE.least, most: SHADE_RANGE.most, step: 1 },
    (value) => events.shade(value),
    () => events.shaded(),
  );
  const restore = button('on-button editor-fix__restore');
  write(restore, words.restore);
  setTip(restore, words.restoreTip);
  restore.addEventListener('click', () => events.restore());
  const note = element('p', 'editor-note');
  write(note, words.note);
  root.append(state, label, grid, none, shade.element, restore, note);

  /** The variant buttons by place in the grid, with the picture each shows. */
  let tiles: {
    readonly button: HTMLButtonElement;
    readonly canvas: HTMLCanvasElement;
    readonly variant: TransitionVariant;
  }[] = [];
  const list = new Intl.ListFormat(bcp47Tag(), { type: 'conjunction' });
  const variantText = (variant: TransitionVariant, records: readonly string[]): string =>
    formatMessage(words.variant, {
      corners: list.format(coveredCorners(variant.pair).map((corner) => words.corners[corner])),
      pattern: records.indexOf(variant.record) + 1,
    });
  /** The variant buttons for `variants`, made anew. */
  const buildTiles = (variants: readonly TransitionVariant[]): void => {
    const records = [...new Set(variants.map((variant) => variant.record))];
    const ordered = PAIR_ORDER.flatMap((pair) => variants.filter((variant) => variant.pair === pair));
    tiles = ordered.map((variant) => {
      const tile = button('editor-fix__variant');
      const canvas = element('canvas', '');
      canvas.style.width = `${PICTURE_PX.width}px`;
      canvas.style.height = `${PICTURE_PX.height}px`;
      canvas.setAttribute('aria-hidden', 'true');
      tile.append(canvas);
      const text = variantText(variant, records);
      tile.setAttribute('aria-label', text);
      setTip(tile, text);
      tile.tabIndex = -1;
      tile.addEventListener('click', () => events.pick(variant));
      return { button: tile, canvas, variant };
    });
    grid.replaceChildren(...tiles.map((tile) => tile.button));
  };
  let shownVariants: readonly TransitionVariant[] = [];

  // The arrows walk the grid's rows and columns; the keyboard leaves it with Tab.
  const keyboardFocused = keyboardFocusWithin(grid);
  grid.addEventListener('keydown', (event) => {
    const focused = document.activeElement;
    const at = tiles.findIndex(({ button: tile }) => tile === focused);
    if (at < 0 || !keyboardFocused(event)) return;
    const lines = Array.from({ length: Math.ceil(tiles.length / VARIANT_COLUMNS) }, (_, line) =>
      Math.min(VARIANT_COLUMNS, tiles.length - line * VARIANT_COLUMNS),
    );
    const place: GridPlace = { line: Math.floor(at / VARIANT_COLUMNS), column: at % VARIANT_COLUMNS };
    const next = gridWalk(event, place, lines);
    const tile = next === null ? undefined : tiles[next.line * VARIANT_COLUMNS + next.column];
    if (tile === undefined) return;
    event.preventDefault();
    for (const { button: other } of tiles) other.tabIndex = other === tile.button ? 0 : -1;
    tile.button.focus();
  });

  return {
    element: root,
    show(at, fix, redraw) {
      if (at === null || fix === null) {
        write(state, words.idle);
        for (const node of [label, grid, none, shade.element, restore]) setHidden(node, true);
        return;
      }
      const variants = fix.variants;
      const others =
        variants.length !== shownVariants.length ||
        variants.some((variant, index) => !sameVariant(shownVariants[index] ?? null, variant));
      shownVariants = variants;
      if (others) buildTiles(variants);
      if (others || redraw)
        void pictures.draw(
          terrain,
          at,
          tiles.map(({ canvas, variant }) => ({ canvas, variant })),
        );
      const [hx, hy] = cellNode(at.column, at.row);
      const parts = [formatMessage(words.chosen, { x: hx, y: hy })];
      if (fix.automatic) parts.push(words.automatic);
      else if (fix.picked) parts.push(words.picked);
      else if (!fix.shadeSet) parts.push(words.imported);
      if (fix.shadeSet) parts.push(words.shaded);
      write(state, parts.join(' '));
      const offered = variants.length > 0;
      setHidden(label, !offered);
      setHidden(grid, !offered);
      setHidden(none, offered);
      setHidden(shade.element, false);
      setHidden(restore, false);
      const pressed = tiles.find(({ variant }) => sameVariant(fix.held, variant)) ?? null;
      for (const tile of tiles) setAttribute(tile.button, 'aria-pressed', String(tile === pressed));
      // The grid is one tab stop: the pressed variant, else the first.
      const stop = pressed ?? tiles[0] ?? null;
      if (!tiles.some(({ button: tile }) => tile === document.activeElement))
        for (const tile of tiles) tile.button.tabIndex = tile === stop ? 0 : -1;
      shade.show(fix.shade);
    },
  };
}
