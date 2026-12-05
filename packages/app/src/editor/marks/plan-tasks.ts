import type { Viewport } from '@open-northland/render';
import { Container, Graphics, Text } from 'pixi.js';
import {
  drawLabelPlate,
  GOLD,
  INK,
  LABEL_BACK,
  LABEL_FONT,
  LABEL_PAD_X_PX,
  LABEL_PX,
  LIGHT,
  WARM_LABEL_BACK,
} from '../layers/map-label.js';
import { DRAWN_MARGIN } from '../layers/range.js';
import { dashedOutline, dashedSegment, hexagonCorners, type NodeWorld, type WorldBox } from './hexagon.js';
import type { PlanLook, PlanMark } from './plan-marks.js';

/** The marks' look in screen px. Editor design values. */
const LINE_PX = 2;
const POST_LINE_PX = 1.5;
const INK_PX = 2;
const STANDING_FILL_ALPHA = 0.06;
const POST_ALPHA = 0.45;
const DASH_PX = 9;
const GAP_PX = 6;
const ARROW_HEAD_PX = 12;
/** An arrowhead's half width over its length. */
const ARROW_HEAD_SPREAD = 0.55;
const SPAWN_RADIUS_PX = 8;
const RALLY_RADIUS_PX = 6;
/** The room between a label's plate and its badge's. */
const BADGE_GAP_PX = 4;
/** A label stands this far under its node or its area's centre. */
const LABEL_UNDER_PX = 18;
/** How far past its node or outline a mark's label, badge or head may reach, so one just off the view
 *  is still drawn. */
const MARK_REACH_PX = 120;
const HALF = 0.5;
/** A label's text is drawn white and coloured by its tint. */
const TINTED_FILL = 0xffffff;

/** A mark with its place in world px, worked out once when the marks change. */
type Placed =
  | {
      readonly kind: 'area';
      readonly mark: Extract<PlanMark, { kind: 'area' }>;
      readonly box: WorldBox;
      readonly corners: number[];
      readonly x: number;
      readonly y: number;
    }
  | {
      readonly kind: 'point';
      readonly mark: Extract<PlanMark, { kind: 'point' }>;
      readonly box: WorldBox;
      readonly x: number;
      readonly y: number;
    }
  | {
      readonly kind: 'arrow';
      readonly mark: Extract<PlanMark, { kind: 'arrow' }>;
      readonly box: WorldBox;
      readonly from: readonly [number, number];
      readonly to: readonly [number, number];
    };

export interface PlanTaskMarks {
  readonly container: Container;
  /** Show `marks` in place of the ones shown before. */
  show(marks: readonly PlanMark[]): void;
  /** After the view moved: `view` is the world box the uncovered part of the screen shows, at `scale`. */
  frame(view: Viewport, scale: number): void;
  /** Whether the marks show: while they do not, nothing is drawn until they do again. */
  setShown(shown: boolean): void;
  dispose(): void;
}

function boxOf(points: readonly number[]): WorldBox {
  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (let at = 0; at < points.length; at += 2) {
    const x = points[at] ?? 0;
    const y = points[at + 1] ?? 0;
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }
  return { minX, maxX, minY, maxY };
}

const grown = (box: WorldBox, by: number): WorldBox => ({
  minX: box.minX - by,
  maxX: box.maxX + by,
  minY: box.minY - by,
  maxY: box.maxY + by,
});

const meets = (a: WorldBox, b: WorldBox): boolean =>
  a.minX <= b.maxX && a.maxX >= b.minX && a.minY <= b.maxY && a.maxY >= b.minY;

const holds = (outer: WorldBox, inner: WorldBox): boolean =>
  outer.minX <= inner.minX &&
  outer.maxX >= inner.maxX &&
  outer.minY <= inner.minY &&
  outer.maxY >= inner.maxY;

/** Where the segment from `(x0, y0)` towards `(x1, y1)` first crosses the closed outline `corners`, as a
 *  share of its length; null when it crosses none, as from inside. */
function firstCrossing(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  corners: readonly number[],
): number | null {
  let first: number | null = null;
  const count = corners.length / 2;
  for (let at = 0; at < count; at++) {
    const ax = corners[2 * at] ?? 0;
    const ay = corners[2 * at + 1] ?? 0;
    const bx = corners[(2 * at + 2) % corners.length] ?? 0;
    const by = corners[(2 * at + 3) % corners.length] ?? 0;
    const across = (x1 - x0) * (by - ay) - (y1 - y0) * (bx - ax);
    if (across === 0) continue;
    const share = ((ax - x0) * (by - ay) - (ay - y0) * (bx - ax)) / across;
    const along = ((ax - x0) * (y1 - y0) - (ay - y0) * (x1 - x0)) / across;
    if (share >= 0 && share <= 1 && along >= 0 && along <= 1 && (first === null || share < first))
      first = share;
  }
  return first;
}

/**
 * The tasks of computer plans over the map, in their seats' colours, lines and words the same size on
 * screen at every zoom: a defended or attacked area outlined with its soldiers' bounds, an attack's
 * arrow from where its band gathers, the point people are placed at with their count, the idle
 * soldiers' post faint. A standing order is solid and pale-filled, a conditional one dashed with its
 * condition's badge. Only the marks the view meets, plus a margin, are drawn, and again only when the
 * marks change, the zoom changes or the view leaves what was drawn.
 */
export function createPlanTaskMarks(world: NodeWorld): PlanTaskMarks {
  const container = new Container();
  const shapes = new Graphics();
  const labels = new Container();
  container.addChild(shapes, labels);
  // Canvas text as the starts' marks use, sharp at every zoom; a plan's labels are few.
  const pool: { readonly box: Container; readonly back: Graphics; readonly text: Text }[] = [];
  let used = 0;
  let placed: readonly Placed[] = [];
  let shown = true;
  let stale = true;
  let view: { readonly box: WorldBox; readonly scale: number } | null = null;
  let drawn: { readonly box: WorldBox; readonly scale: number } | null = null;

  const place = (mark: PlanMark): Placed | null => {
    switch (mark.kind) {
      case 'area': {
        const corners = hexagonCorners(world, mark.hx, mark.hy, mark.range);
        const { x, y } = world(mark.hx, mark.hy);
        return { kind: 'area', mark, corners, x, y, box: boxOf(corners) };
      }
      case 'point': {
        const { x, y } = world(mark.hx, mark.hy);
        return { kind: 'point', mark, x, y, box: { minX: x, maxX: x, minY: y, maxY: y } };
      }
      case 'arrow': {
        const from = world(mark.from.hx, mark.from.hy);
        const centre = world(mark.to.hx, mark.to.hy);
        // A point has no outline to stop at: the arrow ends on it.
        const share =
          mark.to.range === 0
            ? 1
            : firstCrossing(
                from.x,
                from.y,
                centre.x,
                centre.y,
                hexagonCorners(world, mark.to.hx, mark.to.hy, mark.to.range),
              );
        // A band that gathers inside its target walks no way to it.
        if (share === null || share === 0) return null;
        const to = [from.x + (centre.x - from.x) * share, from.y + (centre.y - from.y) * share] as const;
        return { kind: 'arrow', mark, from: [from.x, from.y], to, box: boxOf([from.x, from.y, ...to]) };
      }
    }
  };

  /** A plate of words centred on `(x, y)` in world px: its container and its width on screen. */
  const label = (
    x: number,
    y: number,
    words: string,
    badge: boolean,
    scale: number,
  ): { readonly box: Container; readonly width: number } => {
    let made = pool[used];
    if (made === undefined) {
      const text = new Text({
        text: '',
        style: { fontFamily: LABEL_FONT, fontSize: LABEL_PX, fontWeight: 'bold', fill: TINTED_FILL },
      });
      text.anchor.set(HALF);
      made = { box: new Container(), back: new Graphics(), text };
      made.box.addChild(made.back, made.text);
      labels.addChild(made.box);
      pool.push(made);
    }
    used += 1;
    made.box.visible = true;
    made.box.position.set(x, y);
    made.box.scale.set(1 / scale);
    made.text.text = words;
    made.text.tint = badge ? GOLD : LIGHT;
    const { width, height } = made.text;
    drawLabelPlate(
      made.back,
      { left: -width * HALF, top: -height * HALF, width, height },
      badge ? WARM_LABEL_BACK : LABEL_BACK,
      badge ? GOLD : null,
    );
    return { box: made.box, width };
  };

  /** A label and, beside it, a badge, as one row centred on `(x, y)`. */
  const words = (x: number, y: number, text: string | null, badge: string | null, scale: number): void => {
    const main = text === null ? null : label(x, y, text, false, scale);
    if (badge === null) return;
    const made = label(x, y, badge, true, scale);
    // Right of the label; each plate reaches its padding past its words.
    if (main !== null)
      made.box.x = x + ((main.width + made.width) * HALF + 2 * LABEL_PAD_X_PX + BADGE_GAP_PX) / scale;
  };

  /** Lay the line along `points` (closed, or open for a segment), dashed for a conditional look; a
   *  dashed line only where it crosses `within`, as a large area's outline runs mostly off the view. */
  const lay = (
    points: readonly number[],
    look: PlanLook,
    closed: boolean,
    scale: number,
    within: WorldBox,
  ): void => {
    if (look !== 'conditional') {
      shapes.poly([...points], closed);
      return;
    }
    if (closed) dashedOutline(shapes, points, DASH_PX / scale, GAP_PX / scale, within);
    else {
      const [x0 = 0, y0 = 0, x1 = 0, y1 = 0] = points;
      dashedSegment(shapes, [x0, y0, x1, y1], DASH_PX / scale, GAP_PX / scale, within);
    }
  };

  /** Stroke `points` dark under the seat's colour, so the line reads on every ground. */
  const line = (
    points: readonly number[],
    colour: number,
    look: PlanLook,
    closed: boolean,
    scale: number,
    within: WorldBox,
  ) => {
    if (look === 'post') {
      lay(points, look, closed, scale, within);
      shapes.stroke({ color: colour, width: POST_LINE_PX / scale, alpha: POST_ALPHA });
      return;
    }
    lay(points, look, closed, scale, within);
    shapes.stroke({ color: INK, width: (LINE_PX + INK_PX) / scale });
    lay(points, look, closed, scale, within);
    shapes.stroke({ color: colour, width: LINE_PX / scale });
  };

  const drawOne = (each: Placed, scale: number, within: WorldBox): void => {
    switch (each.kind) {
      case 'area': {
        const { mark } = each;
        if (mark.look === 'standing')
          shapes.poly(each.corners).fill({ color: mark.colour, alpha: STANDING_FILL_ALPHA });
        line(each.corners, mark.colour, mark.look, true, scale, within);
        // Under the centre, where the Gracze stage names the place above it.
        words(each.x, each.y + LABEL_UNDER_PX / scale, mark.label, mark.badge, scale);
        return;
      }
      case 'arrow': {
        const { mark, from, to } = each;
        line([...from, ...to], mark.colour, mark.look, false, scale, within);
        const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
        const head = Math.min(length, ARROW_HEAD_PX / scale);
        const ux = (to[0] - from[0]) / length;
        const uy = (to[1] - from[1]) / length;
        const spread = head * ARROW_HEAD_SPREAD;
        const back = [to[0] - ux * head, to[1] - uy * head] as const;
        shapes
          .poly([
            to[0],
            to[1],
            back[0] - uy * spread,
            back[1] + ux * spread,
            back[0] + uy * spread,
            back[1] - ux * spread,
          ])
          .fill(mark.colour)
          .stroke({ color: INK, width: INK_PX / scale });
        return;
      }
      case 'point': {
        const { mark, x, y } = each;
        if (mark.role === 'rally') {
          shapes
            .circle(x, y, RALLY_RADIUS_PX / scale)
            .stroke({ color: INK, width: (LINE_PX + INK_PX) / scale });
          shapes.circle(x, y, RALLY_RADIUS_PX / scale).stroke({ color: mark.colour, width: LINE_PX / scale });
        } else {
          shapes
            .circle(x, y, SPAWN_RADIUS_PX / scale)
            .fill(mark.colour)
            .stroke({ color: INK, width: INK_PX / scale });
        }
        words(x, y + LABEL_UNDER_PX / scale, mark.label, mark.badge, scale);
        return;
      }
    }
  };

  const update = (): void => {
    if (!shown || view === null) return;
    if (!stale && drawn !== null && drawn.scale === view.scale && holds(drawn.box, view.box)) return;
    const { box, scale } = view;
    const margin = Math.max(box.maxX - box.minX, box.maxY - box.minY) * DRAWN_MARGIN;
    const reach = grown(box, margin);
    shapes.clear();
    for (const each of pool) each.box.visible = false;
    used = 0;
    const markReach = MARK_REACH_PX / scale;
    for (const each of placed) if (meets(grown(each.box, markReach), reach)) drawOne(each, scale, reach);
    drawn = { box: reach, scale };
    stale = false;
  };

  return {
    container,
    show(marks) {
      placed = marks.flatMap((mark) => place(mark) ?? []);
      stale = true;
      update();
    },
    frame(next, scale) {
      view = { box: next, scale };
      update();
    },
    setShown(next) {
      shown = next;
      container.visible = next;
      update();
    },
    dispose() {
      container.destroy({ children: true });
    },
  };
}
