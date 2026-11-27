import type { Viewport } from '@open-northland/render';
import { BitmapText, Container, Graphics } from 'pixi.js';
import type { CellGrid } from '../../layers/cells.js';
import { createTwoToneLine } from '../../layers/lines.js';
import { NODE_STEP_X, NODE_STEP_Y } from '../../layers/range.js';

/** A rectangle of nodes, its corners inclusive. */
export interface NodeRect {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

/** What the outline draws: each area with its name, `lit` the selected one, and the one a drag makes. */
export interface WeatherOutlineView {
  readonly areas: readonly { readonly rect: NodeRect; readonly label: string; readonly lit: boolean }[];
  readonly drag: NodeRect | null;
}

/** The look of the outlines, in screen px. Editor design values after the mockup's frames. */
const AREA_LINE = { light: 0xfff6de, lightHalfPx: 1, inkHalfPx: 2.5 };
const LIT_LINE = { light: 0xffe9a8, lightHalfPx: 1.25, inkHalfPx: 2.25 };
const LABEL_FONT = 'Alegreya Sans, sans-serif';
const LABEL_PX = 12.5;
const LABEL_PAD_X_PX = 6;
const LABEL_PAD_Y_PX = 2;
const LABEL_BACK = 0x3a2c10;
const LABEL_BACK_ALPHA = 0.94;
const LABEL_INK = 0xfff6de;
const HANDLE_HALF_PX = 4;
const HANDLE_INK_PX = 1.5;
const GOLD = 0xffe9a8;
const INK = 0x14110c;
/** An outline runs half a node outside the nodes it holds, as their diamonds reach. */
const HALF_NODE = 0.5;
/** A node in the middle of an odd row lies this share of a node step east. */
const ODD_ROW_SHIFT = 0.5;
/** A row of cell vertices is two rows of nodes, and a vertex two node steps from the next. */
const NODES_PER_CELL = 2;

/** A label's box in world px. */
export interface LabelBox {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

const overlaps = (a: LabelBox, b: LabelBox): boolean =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

/** `box`, moved down past each of `placed` it would cover, so no label hides another where frames share
 *  a corner or the view's edge holds both names. Each step clears one more placed box. */
export function stackedLabel(box: LabelBox, placed: readonly LabelBox[]): LabelBox {
  let moved = box;
  for (let step = 0; step < placed.length; step++) {
    const under = placed.find((other) => overlaps(moved, other));
    if (under === undefined) break;
    const drop = under.bottom - moved.top;
    moved = { ...moved, top: moved.top + drop, bottom: moved.bottom + drop };
  }
  return moved;
}

export interface WeatherOutline {
  readonly container: Container;
  show(view: WeatherOutlineView | null): void;
  /** The part of the view no bar covers and its scale, which the line widths follow and which keeps a
   *  frame's name in sight. */
  frame(view: Viewport, scale: number): void;
  /** The ground was drawn again: the outlines take its lift. */
  groundDrawn(): void;
  dispose(): void;
}

/**
 * The weather areas of the map as frames on the ground (UI.md "Teren", „Obszar pogody”): each frame
 * round its nodes, lifted as the ground lifts them, its kind and density named at its corner; the
 * selected one in gold with a handle on each edge, and the frame of a drag.
 */
export function createWeatherOutline(cells: CellGrid): WeatherOutline {
  const lines = createTwoToneLine(AREA_LINE);
  const lit = createTwoToneLine(LIT_LINE);
  const handles = new Graphics();
  const labels = new Container();
  const container = new Container();
  container.addChild(lines.container, lit.container, handles, labels);
  const pool: { readonly box: Container; readonly back: Graphics; readonly text: BitmapText }[] = [];
  let shown: WeatherOutlineView | null = null;
  let scale = 1;
  let seen: Viewport | null = null;

  /** The world point of a place in nodes, lifted by the ground at the vertex nearest it. */
  const at = (hx: number, hy: number): readonly [number, number] => {
    const row = Math.min(cells.height - 1, Math.max(0, Math.round(hy / NODES_PER_CELL)));
    const column = Math.min(cells.width - 1, Math.max(0, Math.round((hx - (row & 1)) / NODES_PER_CELL)));
    return [hx * NODE_STEP_X, hy * NODE_STEP_Y - cells.liftAt(column, row)];
  };
  /** The frame's corners: half a node outside its nodes, the east side past the odd rows' shift. */
  const frameOf = ({ x0, y0, x1, y1 }: NodeRect) => ({
    left: x0 - HALF_NODE,
    right: x1 + HALF_NODE + (y0 === y1 && (y0 & 1) === 0 ? 0 : ODD_ROW_SHIFT),
    top: y0 - HALF_NODE,
    bottom: y1 + HALF_NODE,
  });
  /** One side of a frame, a point a node apart so the line follows the ground. */
  const side = (line: typeof lines, from: readonly [number, number], to: readonly [number, number]) => {
    const steps = Math.max(1, Math.ceil(Math.max(Math.abs(to[0] - from[0]), Math.abs(to[1] - from[1]))));
    let last = at(from[0], from[1]);
    for (let step = 1; step <= steps; step++) {
      const next = at(
        from[0] + ((to[0] - from[0]) * step) / steps,
        from[1] + ((to[1] - from[1]) * step) / steps,
      );
      line.segment(last[0], last[1], next[0], next[1], scale);
      last = next;
    }
  };
  const frame = (line: typeof lines, rect: NodeRect): void => {
    const { left, right, top, bottom } = frameOf(rect);
    side(line, [left, top], [right, top]);
    side(line, [right, top], [right, bottom]);
    side(line, [right, bottom], [left, bottom]);
    side(line, [left, bottom], [left, top]);
  };
  /** Names `rect` at its corner, below any label of `placed` there, and adds its box to `placed`. */
  const label = (index: number, rect: NodeRect, text: string, gold: boolean, placed: LabelBox[]): void => {
    let made = pool[index];
    if (made === undefined) {
      made = {
        box: new Container(),
        back: new Graphics(),
        text: new BitmapText({
          text: '',
          style: { fontFamily: LABEL_FONT, fontSize: LABEL_PX, fontWeight: 'bold', fill: LABEL_INK },
        }),
      };
      made.box.addChild(made.back, made.text);
      labels.addChild(made.box);
      pool.push(made);
    }
    const { left, top } = frameOf(rect);
    const [x, y] = at(left, top);
    made.box.visible = true;
    made.box.scale.set(1 / scale);
    made.text.text = text;
    made.text.position.set(LABEL_PAD_X_PX, -made.text.height - LABEL_PAD_Y_PX);
    const w = made.text.width + 2 * LABEL_PAD_X_PX;
    const h = made.text.height + 2 * LABEL_PAD_Y_PX;
    // A frame larger than the view keeps its name at the view's edge.
    const right = at(frameOf(rect).right, top)[0];
    const bottom = at(left, frameOf(rect).bottom)[1];
    const inside = (value: number, least: number, most: number) => Math.min(Math.max(value, least), most);
    const boxX =
      seen === null ? x : inside(x, seen.minX, Math.max(x, Math.min(right, seen.maxX) - w / scale));
    const boxY =
      seen === null ? y : inside(y, seen.minY + h / scale, Math.max(y, Math.min(bottom, seen.maxY)));
    const box = stackedLabel(
      { left: boxX, top: boxY - h / scale, right: boxX + w / scale, bottom: boxY },
      placed,
    );
    placed.push(box);
    made.box.position.set(box.left, box.bottom);
    made.back.clear().rect(0, -h, w, h).fill({ color: LABEL_BACK, alpha: LABEL_BACK_ALPHA });
    if (gold) made.back.stroke({ color: GOLD, width: 1 });
  };
  const handlesOf = (rect: NodeRect): void => {
    const { left, right, top, bottom } = frameOf(rect);
    const middleX = (left + right) / 2;
    const middleY = (top + bottom) / 2;
    const half = HANDLE_HALF_PX / scale;
    for (const [hx, hy] of [
      [middleX, top],
      [right, middleY],
      [middleX, bottom],
      [left, middleY],
    ] as const) {
      const [x, y] = at(hx, hy);
      handles
        .rect(x - half, y - half, 2 * half, 2 * half)
        .fill(GOLD)
        .stroke({ color: INK, width: HANDLE_INK_PX / scale });
    }
  };
  const draw = (): void => {
    lines.clear();
    lit.clear();
    handles.clear();
    for (const made of pool) made.box.visible = false;
    const placed: LabelBox[] = [];
    for (const [index, area] of (shown?.areas ?? []).entries()) {
      frame(area.lit ? lit : lines, area.rect);
      label(index, area.rect, area.label, area.lit, placed);
      if (area.lit) handlesOf(area.rect);
    }
    if (shown?.drag !== null && shown?.drag !== undefined) frame(lit, shown.drag);
    lines.commit();
    lit.commit();
  };
  return {
    container,
    show(view) {
      shown = view;
      draw();
    },
    frame(view, next) {
      seen = view;
      scale = next;
      if (shown !== null) draw();
    },
    groundDrawn: () => {
      if (shown !== null) draw();
    },
    dispose() {
      lines.dispose();
      lit.dispose();
      container.destroy({ children: true });
    },
  };
}
