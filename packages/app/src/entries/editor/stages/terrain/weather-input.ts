import { isFieldKey } from '../../../../hud/hotkeys.js';
import type { Tile } from '../../../../view/picking.js';
import type { NodeRect } from './weather-outline.js';

const LEFT_BUTTON = 0;
const LEFT_HELD = 1;
const RIGHT_HELD = 2;

/** A side of a rectangle of nodes, by the corner field it moves. */
export type RectSide = 'x0' | 'x1' | 'y0' | 'y1';

/** The cursor over a side: one that moves along the rows, or across them. */
const SIDE_CURSOR: Readonly<Record<RectSide, string>> = {
  x0: 'ew-resize',
  x1: 'ew-resize',
  y0: 'ns-resize',
  y1: 'ns-resize',
};

/** The rectangle from node `a` to node `b`, whichever corners they are. */
export function rectBetween(a: Tile, b: Tile): NodeRect {
  return {
    x0: Math.min(a.col, b.col),
    y0: Math.min(a.row, b.row),
    x1: Math.max(a.col, b.col),
    y1: Math.max(a.row, b.row),
  };
}

/** The side of `rect` node `at` lies on, within `reach` nodes of it and along it; the nearest. */
export function sideAt(rect: NodeRect, at: Tile, reach: number): RectSide | null {
  const within = (value: number, from: number, to: number) => value >= from - reach && value <= to + reach;
  if (!within(at.col, rect.x0, rect.x1) || !within(at.row, rect.y0, rect.y1)) return null;
  const sides: readonly (readonly [RectSide, number])[] = [
    ['x0', Math.abs(at.col - rect.x0)],
    ['x1', Math.abs(at.col - rect.x1)],
    ['y0', Math.abs(at.row - rect.y0)],
    ['y1', Math.abs(at.row - rect.y1)],
  ];
  let nearest: readonly [RectSide, number] | null = null;
  for (const entry of sides)
    if (entry[1] <= reach && (nearest === null || entry[1] < nearest[1])) nearest = entry;
  return nearest?.[0] ?? null;
}

/** `rect` with `side` moved to node `at`, never past the opposite side. */
export function movedSide(rect: NodeRect, side: RectSide, at: Tile): NodeRect {
  switch (side) {
    case 'x0':
      return { ...rect, x0: Math.min(at.col, rect.x1) };
    case 'x1':
      return { ...rect, x1: Math.max(at.col, rect.x0) };
    case 'y0':
      return { ...rect, y0: Math.min(at.row, rect.y1) };
    case 'y1':
      return { ...rect, y1: Math.max(at.row, rect.y0) };
  }
}

/** The index of the last of `rects` that holds node `at`, the one drawn over the others, or null. */
export function rectAt(rects: readonly NodeRect[], at: Tile): number | null {
  for (let index = rects.length - 1; index >= 0; index--) {
    const rect = rects[index];
    if (
      rect !== undefined &&
      at.col >= rect.x0 &&
      at.col <= rect.x1 &&
      at.row >= rect.y0 &&
      at.row <= rect.y1
    )
      return index;
  }
  return null;
}

export interface WeatherInputDeps {
  readonly canvas: HTMLCanvasElement;
  readonly nodeAt: (clientX: number, clientY: number) => Tile | null;
  readonly spaceGrabs: () => boolean;
  /** Whether the left button draws areas now: the tool is chosen and the map not armed or covered. */
  readonly draws: () => boolean;
  readonly areas: () => readonly NodeRect[];
  readonly selected: () => number | null;
  /** How many nodes from an edge of the selected area the pointer takes it. */
  readonly edgeReach: () => number;
  readonly select: (index: number | null) => void;
  /** A drag on the map ended with `rect`: a new area, or the selected one's edge moved. */
  readonly made: (rect: NodeRect, index: number | null) => void;
  /** The frame a drag shows now, null once it ends. */
  readonly dragging: (rect: NodeRect | null) => void;
}

export interface WeatherInput {
  /** Ends a drag the pointer still holds, as leaving the tool does. */
  end(): void;
  dispose(): void;
}

/**
 * The left button on the map as „Obszar pogody” (UI.md "Teren"): a drag makes an area, over the
 * others too since areas may overlap, a click on an area selects it, and a drag from an edge of the
 * selected one moves that edge.
 * The release ends a drag, and so does a release the canvas never hears of; Esc and the right button
 * take it back, and with no drag let the selection go. The camera keeps the wheel, the middle button
 * and a Space grab.
 */
export function createWeatherInput(deps: WeatherInputDeps): WeatherInput {
  const { canvas } = deps;
  const lifetime = new AbortController();
  const { signal } = lifetime;
  let drag: {
    readonly pointer: number;
    readonly from: Tile;
    /** The selected area whose side moves, or null for a new area. */
    readonly edge: { readonly index: number; readonly side: RectSide; readonly rect: NodeRect } | null;
    /** The area a click there selects, null on free ground. */
    readonly hit: number | null;
    rect: NodeRect;
    moved: boolean;
  } | null = null;

  const end = (keep: boolean): void => {
    const ending = drag;
    if (ending === null) return;
    drag = null;
    deps.dragging(null);
    if (!keep) return;
    if (ending.edge !== null) {
      if (ending.moved) deps.made(ending.rect, ending.edge.index);
      return;
    }
    // A click selects the area under it, and on free ground lets the selection go.
    if (ending.moved) deps.made(ending.rect, null);
    else deps.select(ending.hit);
  };
  const edgeUnder = (at: Tile) => {
    const index = deps.selected();
    const rect = index === null ? undefined : deps.areas()[index];
    if (index === null || rect === undefined) return null;
    const side = sideAt(rect, at, deps.edgeReach());
    return side === null ? null : { index, side, rect };
  };

  canvas.addEventListener(
    'pointerdown',
    (event) => {
      if (event.button !== LEFT_BUTTON || drag !== null || !deps.draws() || deps.spaceGrabs()) return;
      const at = deps.nodeAt(event.clientX, event.clientY);
      if (at === null) return;
      const edge = edgeUnder(at);
      drag = {
        pointer: event.pointerId,
        from: at,
        edge,
        hit: edge === null ? rectAt(deps.areas(), at) : null,
        rect: edge?.rect ?? rectBetween(at, at),
        moved: false,
      };
      canvas.setPointerCapture(event.pointerId);
      deps.dragging(edge === null ? null : edge.rect);
    },
    { signal },
  );
  canvas.addEventListener(
    'pointermove',
    (event) => {
      if (drag === null) {
        const at = deps.draws() ? deps.nodeAt(event.clientX, event.clientY) : null;
        const edge = at === null ? null : edgeUnder(at);
        const cursor = edge === null ? '' : SIDE_CURSOR[edge.side];
        if (canvas.style.cursor !== cursor) canvas.style.cursor = cursor;
        return;
      }
      if (drag.pointer !== event.pointerId) return;
      if ((event.buttons & RIGHT_HELD) !== 0) return end(false);
      if ((event.buttons & LEFT_HELD) === 0) return end(true);
      const at = deps.nodeAt(event.clientX, event.clientY);
      if (at === null) return;
      const rect =
        drag.edge === null ? rectBetween(drag.from, at) : movedSide(drag.edge.rect, drag.edge.side, at);
      if (
        rect.x0 === drag.rect.x0 &&
        rect.x1 === drag.rect.x1 &&
        rect.y0 === drag.rect.y0 &&
        rect.y1 === drag.rect.y1
      )
        return;
      drag.rect = rect;
      drag.moved = true;
      deps.dragging(rect);
    },
    { signal },
  );
  canvas.addEventListener(
    'pointerup',
    (event) => {
      if (drag?.pointer === event.pointerId && event.button === LEFT_BUTTON) end(true);
    },
    { signal },
  );
  for (const type of ['pointercancel', 'lostpointercapture'] as const) {
    canvas.addEventListener(
      type,
      (event) => {
        if (drag?.pointer === event.pointerId) end(true);
      },
      { signal },
    );
  }
  window.addEventListener('blur', () => end(true), { signal });
  /** Esc and the right button take a drag back, and with none let the selection go. */
  const cancel = (event: Event): void => {
    if (drag !== null) {
      event.preventDefault();
      end(false);
      return;
    }
    if (!deps.draws() || deps.selected() === null) return;
    event.preventDefault();
    deps.select(null);
  };
  canvas.addEventListener('contextmenu', cancel, { signal });
  window.addEventListener(
    'keydown',
    (event) => {
      if (event.key === 'Escape' && !isFieldKey(event)) cancel(event);
    },
    { signal, capture: true },
  );

  return {
    end: () => end(true),
    dispose() {
      end(false);
      canvas.style.cursor = '';
      lifetime.abort();
    },
  };
}
