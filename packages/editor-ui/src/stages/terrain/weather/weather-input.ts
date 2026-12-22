import { isFieldKey } from '@open-northland/ui/hotkeys';
import type { Tile } from '@open-northland/world-view/picking';
import { listenOnAndOff } from '../../../brush/brush-input.js';
import { joinRightPress } from '../../../brush/joined-right.js';
import { LEFT_BUTTON, LEFT_HELD, RIGHT_HELD } from '../../../controls/pointer-buttons.js';
import type { NodeRect } from '../weather-outline.js';

/** A side of a rectangle of nodes, by the corner field it moves. */
type RectSide = 'x0' | 'x1' | 'y0' | 'y1';

/** The cursor over a side: one that moves along the rows, or across them. */
const SIDE_CURSOR: Readonly<Record<RectSide, string>> = {
  x0: 'ew-resize',
  x1: 'ew-resize',
  y0: 'ns-resize',
  y1: 'ns-resize',
};

/** The rectangle from node `a` to node `b`, whichever corners they are. */
function rectBetween(a: Tile, b: Tile): NodeRect {
  return {
    x0: Math.min(a.col, b.col),
    y0: Math.min(a.row, b.row),
    x1: Math.max(a.col, b.col),
    y1: Math.max(a.row, b.row),
  };
}

/** The side of `rect` node `at` lies on, within `reach` nodes of it and along it; the nearest. */
function sideAt(rect: NodeRect, at: Tile, reach: number): RectSide | null {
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
function movedSide(rect: NodeRect, side: RectSide, at: Tile): NodeRect {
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

const sizeOf = ({ x0, y0, x1, y1 }: NodeRect): number => (x1 - x0 + 1) * (y1 - y0 + 1);

/**
 * The area a click on node `at` selects when `selected` is selected: the smallest of the areas that
 * hold the node, or, while one of them is selected, the next larger, round to the smallest again; so a
 * repeated click on one spot reaches an area under a later, larger one. Null on free ground.
 */
function clickedArea(rects: readonly NodeRect[], at: Tile, selected: number | null): number | null {
  const under = rects
    .map((rect, index) => ({ rect, index }))
    .filter(({ rect }) => at.col >= rect.x0 && at.col <= rect.x1 && at.row >= rect.y0 && at.row <= rect.y1)
    .sort((a, b) => sizeOf(a.rect) - sizeOf(b.rect) || a.index - b.index)
    .map(({ index }) => index);
  if (under.length === 0) return null;
  const current = selected === null ? -1 : under.indexOf(selected);
  return under[(current + 1) % under.length] ?? null;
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
  /** A drag was taken back with Esc or the right button. */
  readonly cancelled: () => void;
}

export interface WeatherInput {
  /** Ends a drag the pointer still holds, as leaving the tool does. */
  end(): void;
  /** Takes back a drag the pointer still holds, as a change of the areas under it does. */
  cancel(): void;
  dispose(): void;
}

/**
 * The left button on the map as „Obszar pogody”: a drag makes an area, over the
 * others too since areas may overlap, a click selects the smallest area under it and a click again the
 * next, and a drag from an edge of the selected one moves that edge. The release ends a drag, and so
 * does a release the canvas never hears of; Esc and the right button take it back, and with no drag
 * let the selection go. The camera keeps the wheel, the middle button and a Space grab: a drag waits
 * while another button is held or the capture is gone with the left button still down.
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
    rect: NodeRect;
    moved: boolean;
    /** The canvas lost the pointer's capture while the left button stayed down. */
    released: boolean;
  } | null = null;
  let cursor = '';
  const rightTaken = joinRightPress(canvas, signal);

  const end = (keep: boolean): void => {
    const ending = drag;
    if (ending === null) return;
    drag = null;
    deps.dragging(null);
    if (!keep) return;
    // A press that did not move is a click, on an edge too.
    if (!ending.moved) deps.select(clickedArea(deps.areas(), ending.from, deps.selected()));
    else deps.made(ending.rect, ending.edge === null ? null : ending.edge.index);
  };
  const edgeUnder = (at: Tile) => {
    const index = deps.selected();
    const rect = index === null ? undefined : deps.areas()[index];
    if (index === null || rect === undefined) return null;
    const side = sideAt(rect, at, deps.edgeReach());
    return side === null ? null : { index, side, rect };
  };
  const showCursor = (next: string): void => {
    if (next === cursor) return;
    cursor = next;
    canvas.style.cursor = next;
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
        rect: edge?.rect ?? rectBetween(at, at),
        moved: false,
        released: false,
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
        showCursor(edge === null ? '' : SIDE_CURSOR[edge.side]);
        return;
      }
      if (drag.pointer !== event.pointerId) return;
      if ((event.buttons & RIGHT_HELD) !== 0) {
        rightTaken();
        end(false);
        deps.cancelled();
        return;
      }
      if ((event.buttons & LEFT_HELD) === 0) return end(true);
      // Another button with the left moves the view: the frame waits where it stands.
      if (event.buttons !== LEFT_HELD) return;
      if (drag.released) {
        drag.released = false;
        retake(drag.pointer);
      }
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
  listenOnAndOff(
    canvas,
    signal,
    (event) => {
      if (drag?.pointer === event.pointerId && event.button === LEFT_BUTTON) end(true);
    },
    (event) => {
      if (drag?.pointer === event.pointerId) end(true);
    },
  );
  canvas.addEventListener(
    'lostpointercapture',
    (event) => {
      if (drag === null || drag.pointer !== event.pointerId) return;
      if ((event.buttons & LEFT_HELD) === 0) end(true);
      else drag.released = true;
    },
    { signal },
  );
  window.addEventListener('blur', () => end(true), { signal });
  /** Esc and the right button take a drag back, and with none let the selection go. */
  const cancel = (event: Event): void => {
    if (drag !== null) {
      event.preventDefault();
      // The key or the button was the tool's: the shell's own answer to it waits for the next press.
      event.stopPropagation();
      end(false);
      deps.cancelled();
      return;
    }
    if (!deps.draws() || deps.selected() === null) return;
    event.preventDefault();
    event.stopPropagation();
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

  /** Take the pointer's capture back for the canvas, unless the pointer is gone meanwhile. */
  function retake(pointer: number): void {
    try {
      canvas.setPointerCapture(pointer);
    } catch {
      // A pointer no longer active has nothing to capture; its drag ends on the next move.
    }
  }

  return {
    end: () => end(true),
    cancel: () => end(false),
    dispose() {
      end(false);
      showCursor('');
      lifetime.abort();
    },
  };
}
