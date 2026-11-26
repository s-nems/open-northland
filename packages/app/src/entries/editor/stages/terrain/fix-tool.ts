import type { History } from '@open-northland/editor/history';
import type { MapModel, ModelChange } from '@open-northland/editor/model';
import {
  beginShadeStroke,
  type Cell,
  type CellFix,
  cellFixAt,
  type GroundRules,
  pickTransition,
  restoreAutomatic,
  SHADE_RANGE,
  type Stroke,
  type TransitionVariant,
} from '@open-northland/editor/terrain';
import { cellNode } from '@open-northland/render/data';
import { button, element, setAttribute, setHidden, setTip, write } from '../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { bcp47Tag, formatMessage } from '../../../../i18n/index.js';
import { type GridPlace, gridWalk, keyboardFocusWithin } from '../../shell/keys.js';
import { coveredCorners } from './cell-corners.js';
import type { CellOutlineView } from './cell-outline.js';
import { type CellPictures, PICTURE_PX } from './cell-picture.js';
import { createSlider } from './slider.js';

/** The variants four to a row, each pair of corners with its two records side by side, and the rows
 *  in pairs of corners that complement each other: one corner and the other three, the two diagonals.
 *  Editor design values. */
const VARIANT_COLUMNS = 4;
const PAIR_ORDER = [5, 2, 3, 0, 1, 4] as const;
/** The cells round the chosen one whose ground and overlays its pictures show. */
const PICTURE_REACH = { columns: 2, rows: 1 } as const;
/** The lanes a picture draws. */
const PICTURE_LANES: ReadonlySet<string> = new Set([
  'groundA',
  'groundB',
  'transitionsA1',
  'transitionsB1',
  'transitionsA2',
  'transitionsB2',
]);
/** The cells round the chosen one whose heights and ground its shade reads: two rows below and two
 *  columns west, taken both ways. */
const SHADE_REACH = { columns: 2, rows: 2 } as const;
/** The lanes the panel's state reads besides them. */
const STATE_LANES: ReadonlySet<string> = new Set([...PICTURE_LANES, 'picks', 'shade', 'elevation']);

/** What the tool asks of the map view. */
export interface FixMap {
  /** Outline the cell under the pointer and the chosen one; null outlines none. */
  outline(view: CellOutlineView | null): void;
}

export interface FixToolDeps {
  readonly words: EditorMessages['terrain'];
  readonly model: MapModel;
  readonly history: History;
  readonly rules: GroundRules;
  readonly pictures: CellPictures;
  readonly map: FixMap;
  /** Say a passing note by the status bar. */
  readonly say: (text: string) => void;
  /** Take back the passing note: the author did something the tool accepted. */
  readonly quiet: () => void;
  /** A control the keyboard held left the panel: the keyboard goes where the stage says. */
  readonly leave: () => void;
}

/** „Popraw pole” (UI.md "Teren"): the chosen cell's transition variants, its shade and the way back to
 *  the automatic ones. */
export interface FixTool {
  readonly panel: HTMLElement;
  /** The cell the panel works on, chosen on the map; null for none. */
  readonly chosen: Cell | null;
  choose(cell: Cell | null): void;
  /** The cell a click would choose, under the pointer; null off the map. */
  hover(cell: Cell | null): void;
  /** Whether the outlines show: while the tool is chosen on its open stage. */
  setShown(shown: boolean): void;
  dispose(): void;
}

const sameCell = (a: Cell | null, b: Cell | null): boolean =>
  a === b || (a !== null && b !== null && a.column === b.column && a.row === b.row);
const sameVariant = (a: TransitionVariant | null, b: TransitionVariant): boolean =>
  a !== null && a.record === b.record && a.pair === b.pair;

export function createFixTool(deps: FixToolDeps): FixTool {
  const { model, history, rules, map } = deps;
  const words = deps.words.fix;
  const { terrain } = model.main;
  let chosen: Cell | null = null;
  let hovered: Cell | null = null;
  let shown = false;
  let fix: CellFix | null = null;
  /** The run of „Cień zbocza” in progress, one undo step. */
  let shading: Stroke<number> | null = null;

  const panel = element('div', 'editor-terrain__section editor-fix');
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
    (value) => shadeTo(value),
    () => endShade(),
  );
  const restore = button('on-button editor-fix__restore');
  write(restore, words.restore);
  setTip(restore, words.restoreTip);
  const note = element('p', 'editor-note');
  write(note, words.note);
  panel.append(state, label, grid, none, shade.element, restore, note);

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

  /** The variant buttons for `variants`, drawn anew; the pictures follow once the pages are read. */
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
      tile.addEventListener('click', () => pick(variant));
      return { button: tile, canvas, variant };
    });
    grid.replaceChildren(...tiles.map((tile) => tile.button));
  };
  /** Draws the pictures of the variants for the chosen cell as the map now holds it. */
  const drawPictures = (): void => {
    const at = chosen;
    if (at === null) return;
    void deps.pictures.draw(
      terrain,
      at,
      tiles.map(({ canvas, variant }) => ({ canvas, variant })),
    );
  };
  /** The state line, the pressed variant and the shade, for the chosen cell. */
  const showState = (): void => {
    const at = chosen;
    if (at === null || fix === null) {
      write(state, words.idle);
      for (const node of [label, grid, none, shade.element, restore]) setHidden(node, true);
      return;
    }
    const [hx, hy] = cellNode(at.column, at.row);
    const parts = [formatMessage(words.chosen, { x: hx, y: hy })];
    if (fix.automatic) parts.push(words.automatic);
    else if (fix.picked) parts.push(words.picked);
    else if (!fix.shadeSet) parts.push(words.imported);
    if (fix.shadeSet) parts.push(words.shaded);
    write(state, parts.join(' '));
    const offered = fix.variants.length > 0;
    setHidden(label, !offered);
    setHidden(grid, !offered);
    setHidden(none, offered);
    setHidden(shade.element, false);
    setHidden(restore, false);
    const held = fix.held;
    const pressed = tiles.find(({ variant }) => sameVariant(held, variant)) ?? null;
    for (const tile of tiles) setAttribute(tile.button, 'aria-pressed', String(tile === pressed));
    // The grid is one tab stop: the pressed variant, else the first.
    const stop = pressed ?? tiles[0] ?? null;
    if (!tiles.some(({ button: tile }) => tile === document.activeElement))
      for (const tile of tiles) tile.button.tabIndex = tile === stop ? 0 : -1;
    shade.show(fix.shade);
  };
  /** Reads the chosen cell again; its variants and pictures anew where `pictures`. A control the keyboard
   *  held that went with it hands the keyboard on. */
  const refresh = (pictures: boolean): void => {
    const held = document.activeElement;
    const heldHere = held instanceof HTMLElement && panel.contains(held);
    const at = chosen;
    const before = fix?.variants ?? [];
    fix = at === null ? null : cellFixAt(terrain, rules, at);
    const variants = fix?.variants ?? [];
    const sameVariants =
      before.length === variants.length &&
      before.every((variant, index) => sameVariant(variants[index] ?? null, variant));
    if (!sameVariants) buildTiles(variants);
    if (!sameVariants || pictures) drawPictures();
    showState();
    if (heldHere && (!held.isConnected || held.closest('[hidden]') !== null)) deps.leave();
  };

  const step = (key: 'fixTransition' | 'fixShade' | 'fixRestore') => ({
    key: `terrain.steps.${key}`,
    params: {},
  });
  const pick = (variant: TransitionVariant): void => {
    const at = chosen;
    if (at === null || fix === null) return;
    endShade();
    deps.quiet();
    if (fix.picked && sameVariant(fix.held, variant)) return;
    pickTransition(model, history, rules, at, variant, step('fixTransition'));
  };
  const shadeTo = (value: number): void => {
    const at = chosen;
    if (at === null) return;
    if (shading === null) {
      deps.quiet();
      shading = beginShadeStroke(model, history, rules, at, step('fixShade'));
    }
    shading.stamp(value);
  };
  function endShade(): void {
    const ending = shading;
    shading = null;
    ending?.end();
  }
  restore.addEventListener('click', () => {
    const at = chosen;
    if (at === null || fix === null) return;
    endShade();
    if (fix.automatic) {
      deps.say(words.alreadyAutomatic);
      return;
    }
    deps.quiet();
    restoreAutomatic(model, history, rules, at, step('fixRestore'));
  });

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

  /** Redraws what the change of the map moved round the chosen cell, once an edit, and while the panel
   *  hides once it shows again, so another tool's stroke pays nothing for it. */
  let pending: { pictures: boolean } | null = null;
  let missed = false;
  const touches = (change: ModelChange, reach: { columns: number; rows: number }): boolean => {
    const at = chosen;
    if (at === null || change.kind !== 'cells') return false;
    const { box } = change;
    return (
      box.minCol <= at.column + reach.columns &&
      box.maxCol >= at.column - reach.columns &&
      box.minRow <= at.row + reach.rows &&
      box.maxRow >= at.row - reach.rows
    );
  };
  const stopListening = model.listen((change) => {
    if (change.subMap !== null || chosen === null) return;
    const names =
      change.kind === 'names' && (change.dictionary === 'patterns' || change.dictionary === 'transitions');
    const pictures =
      names || (change.kind === 'cells' && PICTURE_LANES.has(change.lane) && touches(change, PICTURE_REACH));
    const stateMoved = change.kind === 'cells' && STATE_LANES.has(change.lane) && touches(change, SHADE_REACH);
    if (!pictures && !stateMoved) return;
    if (!shown) {
      missed = true;
      return;
    }
    if (pending !== null) {
      pending.pictures ||= pictures;
      return;
    }
    pending = { pictures };
    // One edit tells several lanes: the panel reads the cell once it ended.
    queueMicrotask(() => {
      const redraw = pending?.pictures ?? false;
      pending = null;
      refresh(redraw);
    });
  });

  const outline = (): void => map.outline(shown ? { hovered, chosen } : null);
  refresh(false);
  return {
    panel,
    get chosen() {
      return chosen;
    },
    choose(cell) {
      if (sameCell(cell, chosen)) return;
      endShade();
      chosen = cell;
      refresh(true);
      outline();
    },
    hover(cell) {
      if (sameCell(cell, hovered)) return;
      hovered = cell;
      outline();
    },
    setShown(next) {
      if (!next) endShade();
      if (next === shown) return;
      shown = next;
      if (shown && missed) {
        missed = false;
        refresh(true);
      }
      outline();
    },
    dispose() {
      endShade();
      stopListening();
    },
  };
}
