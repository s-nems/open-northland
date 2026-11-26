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
  type Stroke,
} from '@open-northland/editor/terrain';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import type { CellOutlineView } from './cell-outline.js';
import type { CellPictures } from './cell-picture.js';
import { createFixPanel, sameVariant } from './fix-panel.js';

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
const ESCAPE_KEY = 'Escape';

/** What the tool asks of the map view. */
export interface FixMap {
  readonly canvas: HTMLCanvasElement;
  /** The cell whose ground is drawn under a client point, or null off the map or over the interface. */
  cellAt(clientX: number, clientY: number): Cell | null;
  /** Whether the tool has the map: chosen on its open stage, the map not armed and no popover open. */
  active(): boolean;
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
 *  the automatic ones. A click on the map, which the stage's brush input hears, chooses the cell. */
export interface FixTool {
  readonly panel: HTMLElement;
  /** The cell the panel works on; null for none. */
  readonly chosen: Cell | null;
  choose(cell: Cell | null): void;
  /** The map moved under a still pointer, or was armed or let go: the outline under it follows. */
  follow(): void;
  /** Whether the outlines show: while the tool is chosen on its open stage. */
  setShown(shown: boolean): void;
  dispose(): void;
}

const sameCell = (a: Cell | null, b: Cell | null): boolean =>
  a === b || (a !== null && b !== null && a.column === b.column && a.row === b.row);

export function createFixTool(deps: FixToolDeps): FixTool {
  const { model, history, rules, map } = deps;
  const words = deps.words.fix;
  const { terrain } = model.main;
  const lifetime = new AbortController();
  let chosen: Cell | null = null;
  let hovered: Cell | null = null;
  /** Where the pointer stands over the map, in client px; null off it. */
  let pointer: { readonly x: number; readonly y: number } | null = null;
  let shown = false;
  let fix: CellFix | null = null;
  /** The run of „Cień zbocza” in progress, one undo step. */
  let shading: Stroke<number> | null = null;

  const step = (key: 'fixTransition' | 'fixShade' | 'fixRestore') => ({
    key: `terrain.steps.${key}`,
    params: {},
  });
  function endShade(): void {
    const ending = shading;
    shading = null;
    ending?.end();
  }
  const panel = createFixPanel(words, terrain, deps.pictures, {
    pick(variant) {
      const at = chosen;
      if (at === null || fix === null) return;
      endShade();
      deps.quiet();
      if (fix.picked && sameVariant(fix.held, variant)) return;
      pickTransition(model, history, rules, at, variant, step('fixTransition'));
    },
    shade(value) {
      const at = chosen;
      if (at === null) return;
      if (shading === null) {
        deps.quiet();
        shading = beginShadeStroke(model, history, rules, at, step('fixShade'));
      }
      shading.stamp(value);
    },
    shaded: endShade,
    restore() {
      const at = chosen;
      if (at === null || fix === null) return;
      endShade();
      if (fix.automatic) {
        deps.say(words.alreadyAutomatic);
        return;
      }
      deps.quiet();
      restoreAutomatic(model, history, rules, at, step('fixRestore'));
    },
  });

  /** Reads the chosen cell again, its pictures anew where `pictures`. A control the keyboard held that
   *  went with it hands the keyboard on. */
  const refresh = (pictures: boolean): void => {
    const held = document.activeElement;
    const heldHere = held instanceof HTMLElement && panel.element.contains(held);
    fix = chosen === null ? null : cellFixAt(terrain, rules, chosen);
    panel.show(chosen, fix, pictures);
    if (heldHere && (!held.isConnected || held.closest('[hidden]') !== null)) deps.leave();
  };

  /** Redraws what a change of the map moved round the chosen cell, once an edit, and while the panel
   *  hides once it shows again, so another tool's stroke pays nothing for it. */
  let pending: { pictures: boolean } | null = null;
  let missed = false;
  const touches = (change: ModelChange, reach: { readonly columns: number; readonly rows: number }) => {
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
    const stateMoved =
      change.kind === 'cells' && STATE_LANES.has(change.lane) && touches(change, SHADE_REACH);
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
  const hover = (): void => {
    const next = map.active() && pointer !== null ? map.cellAt(pointer.x, pointer.y) : null;
    if (sameCell(next, hovered)) return;
    hovered = next;
    outline();
  };
  const choose = (cell: Cell | null): void => {
    if (sameCell(cell, chosen)) return;
    endShade();
    chosen = cell;
    refresh(true);
    outline();
  };
  // The cell a click would choose follows the pointer; the right button and Esc let the chosen one go,
  // after the brush input took back a choice in progress.
  const { canvas } = map;
  const { signal } = lifetime;
  canvas.addEventListener(
    'pointermove',
    (event) => {
      pointer = { x: event.clientX, y: event.clientY };
      hover();
    },
    { signal },
  );
  canvas.addEventListener(
    'pointerleave',
    () => {
      pointer = null;
      hover();
    },
    { signal },
  );
  const letGo = (event: Event): void => {
    if (event.defaultPrevented || !map.active() || chosen === null) return;
    event.preventDefault();
    choose(null);
  };
  canvas.addEventListener('contextmenu', letGo, { signal });
  window.addEventListener(
    'keydown',
    (event) => {
      if (event.key === ESCAPE_KEY && !event.ctrlKey && !event.metaKey && !event.altKey) letGo(event);
    },
    { signal },
  );

  refresh(false);
  return {
    panel: panel.element,
    get chosen() {
      return chosen;
    },
    choose,
    follow: hover,
    setShown(next) {
      if (!next) endShade();
      if (next === shown) return;
      shown = next;
      if (shown && missed) {
        missed = false;
        refresh(true);
      }
      hover();
      outline();
    },
    dispose() {
      endShade();
      lifetime.abort();
      stopListening();
    },
  };
}
