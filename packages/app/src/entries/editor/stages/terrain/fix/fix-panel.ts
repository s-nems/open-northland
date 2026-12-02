import type { EditorTerrain } from '@open-northland/editor/model';
import {
  type Cell,
  type CellFix,
  type CellLook,
  SHADE_RANGE,
  sameLayers,
  type TransitionVariant,
} from '@open-northland/editor/terrain';
import { cellNode } from '@open-northland/render/data';
import { button, element, setAttribute, setHidden, setTip, write } from '../../../../../hud/dom/parts/dom.js';
import { type EditorMessages, joinSentences } from '../../../../../i18n/editor/index.js';
import { bcp47Tag, formatMessage } from '../../../../../i18n/index.js';
import { createSlider } from '../../../controls/slider.js';
import { type GridPlace, gridWalk, keyboardFocusWithin } from '../../../shell/keys.js';
import { createShowOnMap } from '../../../shell/map/show-on-map.js';
import { coveredCorners } from './cell-corners.js';
import { type CellPictures, PICTURE_PX } from './cell-picture.js';

/** The variants four to a row, each pair of corners with its two records side by side, and the rows
 *  in pairs of corners that complement each other: one corner and the other three, the two diagonals.
 *  „Teraz” stands alone in the row above them. Editor design values. */
const VARIANT_COLUMNS = 4;
const PAIR_ORDER = [5, 2, 3, 0, 1, 4] as const;
/** The layer 2 overlays among a cell's layers A1, B1, A2, B2, which a variant leaves as they are. */
const SECOND_LAYERS = 2;

export const sameVariant = (a: TransitionVariant | null, b: TransitionVariant): boolean =>
  a !== null && a.record === b.record && a.pair === b.pair;

export interface FixPanelEvents {
  readonly pick: (variant: TransitionVariant) => void;
  /** „Teraz”: the look the cell had when it was chosen. */
  readonly stored: () => void;
  /** „Cień zbocza” moved to `value`. */
  readonly shade: (value: number) => void;
  /** The author let go of „Cień zbocza”, or a run of its keys ended. */
  readonly shaded: () => void;
  readonly restore: () => void;
  /** „Pokaż na mapie” of the chosen cell at node `(hx, hy)`. */
  readonly show: (hx: number, hy: number) => void;
}

export interface FixPanel {
  readonly element: HTMLElement;
  /** Show the cell `at` as `fix` reads it, `look` the one it had when it was chosen, or with neither
   *  the panel's first words; the pictures are drawn anew where `pictures` or the variants are others. */
  show(at: Cell | null, fix: CellFix | null, look: CellLook | null, pictures: boolean): void;
}

/** A tile of the grid: „Teraz” (null) or a variant, with the picture it shows. */
interface Tile {
  readonly button: HTMLButtonElement;
  readonly canvas: HTMLCanvasElement;
  readonly choice: TransitionVariant | null;
}

/**
 * The options of „Popraw pole”: what the chosen cell holds, „Teraz” and its twelve
 * variants as pictures of the cell on the map, „Cień zbocza” and „Przywróć dobór automatyczny”.
 */
export function createFixPanel(
  words: EditorMessages['terrain']['fix'],
  shell: EditorMessages['shell'],
  terrain: EditorTerrain,
  pictures: CellPictures,
  events: FixPanelEvents,
): FixPanel {
  const root = element('div', 'editor-terrain__section editor-fix');
  const stateLine = element('p', 'editor-note editor-fix__state');
  const state = element('span', '');
  const showCell = createShowOnMap(shell);
  stateLine.append(state, showCell.element);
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
  root.append(stateLine, label, grid, none, shade.element, restore, note);

  const tileOf = (choice: TransitionVariant | null, text: string): Tile => {
    const tile = button('editor-fix__variant');
    const canvas = element('canvas', '');
    canvas.style.width = `${PICTURE_PX.width}px`;
    canvas.style.height = `${PICTURE_PX.height}px`;
    canvas.setAttribute('aria-hidden', 'true');
    tile.append(canvas);
    tile.setAttribute('aria-label', text);
    setTip(tile, text);
    tile.tabIndex = -1;
    tile.addEventListener('click', () => (choice === null ? events.stored() : events.pick(choice)));
    return { button: tile, canvas, choice };
  };
  // „Teraz” wears its name on its picture and says beside it what it is.
  const now = tileOf(null, words.nowNote);
  const badge = element('span', 'editor-fix__badge');
  write(badge, words.now);
  badge.setAttribute('aria-hidden', 'true');
  now.button.append(badge);
  const nowNote = element('p', 'editor-note editor-fix__now-note');
  write(nowNote, words.nowNote);
  nowNote.setAttribute('aria-hidden', 'true');

  /** The grid's tiles by place: „Teraz”, then the variants, four to a line. */
  let tiles: readonly Tile[] = [now];
  const list = new Intl.ListFormat(bcp47Tag(), { type: 'conjunction' });
  const variantText = (variant: TransitionVariant, records: readonly string[]): string =>
    formatMessage(words.variant, {
      corners: list.format(coveredCorners(variant.pair).map((corner) => words.corners[corner])),
      pattern: records.indexOf(variant.record) + 1,
    });
  /** The variant tiles for `variants`, made anew after „Teraz”. */
  const buildTiles = (variants: readonly TransitionVariant[]): void => {
    const records = [...new Set(variants.map((variant) => variant.record))];
    const ordered = PAIR_ORDER.flatMap((pair) => variants.filter((variant) => variant.pair === pair));
    tiles = [now, ...ordered.map((variant) => tileOf(variant, variantText(variant, records)))];
    grid.replaceChildren(now.button, nowNote, ...tiles.slice(1).map((tile) => tile.button));
  };
  let shownVariants: readonly TransitionVariant[] = [];

  /** A tile's place: „Teraz” alone on line 0, the variants four to a line after it. */
  const placeOf = (at: number): GridPlace =>
    at === 0
      ? { line: 0, column: 0 }
      : { line: 1 + Math.floor((at - 1) / VARIANT_COLUMNS), column: (at - 1) % VARIANT_COLUMNS };
  // The arrows walk the grid's lines and columns; the keyboard leaves it with Tab.
  const keyboardFocused = keyboardFocusWithin(grid);
  grid.addEventListener('keydown', (event) => {
    const focused = document.activeElement;
    const at = tiles.findIndex(({ button: tile }) => tile === focused);
    if (at < 0 || !keyboardFocused(event)) return;
    const variants = tiles.length - 1;
    const lines = [
      1,
      ...Array.from({ length: Math.ceil(variants / VARIANT_COLUMNS) }, (_, line) =>
        Math.min(VARIANT_COLUMNS, variants - line * VARIANT_COLUMNS),
      ),
    ];
    const next = gridWalk(event, placeOf(at), lines);
    const tile =
      next === null
        ? undefined
        : tiles[next.line === 0 ? 0 : 1 + (next.line - 1) * VARIANT_COLUMNS + next.column];
    if (tile === undefined) return;
    event.preventDefault();
    for (const { button: other } of tiles) other.tabIndex = other === tile.button ? 0 : -1;
    tile.button.focus();
  });

  return {
    element: root,
    show(at, fix, look, redraw) {
      if (at === null || fix === null || look === null) {
        write(state, words.idle);
        showCell.set(null);
        for (const node of [label, grid, none, shade.element, restore]) setHidden(node, true);
        return;
      }
      const variants = fix.variants;
      const others =
        variants.length !== shownVariants.length ||
        variants.some((variant, index) => !sameVariant(shownVariants[index] ?? null, variant));
      shownVariants = variants;
      if (others) buildTiles(variants);
      if (others || redraw) {
        const second = fix.layers.slice(SECOND_LAYERS);
        void pictures.draw(
          terrain,
          at,
          tiles.map(({ canvas, choice }) => ({
            canvas,
            layers: choice === null ? look.layers : [choice, choice, ...second],
          })),
        );
      }
      const [hx, hy] = cellNode(at.column, at.row);
      const parts = [formatMessage(words.chosen, { x: hx, y: hy })];
      showCell.set(() => events.show(hx, hy));
      if (fix.automatic) parts.push(words.automatic);
      else if (fix.picked) parts.push(words.picked);
      else if (!fix.shadeSet) parts.push(words.imported);
      if (fix.shadeSet) parts.push(words.shaded);
      write(state, joinSentences(shell, parts));
      const offered = variants.length > 0;
      setHidden(label, !offered);
      setHidden(grid, !offered);
      setHidden(none, offered);
      setHidden(shade.element, false);
      setHidden(restore, false);
      // The tile lit is the cell as it looks: its variant, or „Teraz” while it keeps its first look.
      const pressed =
        tiles.find(({ choice }) => choice !== null && sameVariant(fix.held, choice)) ??
        (fix.held === null && sameLayers(fix, look) ? now : null);
      for (const tile of tiles) setAttribute(tile.button, 'aria-pressed', String(tile === pressed));
      // The grid is one tab stop: the lit tile, else „Teraz”.
      const stop = pressed ?? now;
      if (!tiles.some(({ button: tile }) => tile === document.activeElement))
        for (const tile of tiles) tile.button.tabIndex = tile === stop ? 0 : -1;
      shade.show(fix.shade);
    },
  };
}
