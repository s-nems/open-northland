import { type ElevationField, type Viewport, WashMesh } from '@open-northland/render';
import { nodeBounds } from '@open-northland/world-view/picking';
import { BitmapText, Container, Graphics, GraphicsContext } from 'pixi.js';
import type { CellGrid } from '../layers/cells.js';
import { DIAMOND_CORNERS, eachDiamondEdge, nodeCentre, nodeDiamond } from '../layers/grid.js';
import { AREA_INK_HALF_PX, lineQuad } from '../layers/lines.js';
import {
  drawLabelPlate,
  GOLD,
  INK,
  LABEL_BACK,
  LABEL_FONT,
  LABEL_GAP_PX,
  LABEL_PX,
  PARCHMENT,
  WARM_LABEL_BACK,
} from '../layers/map-label.js';
import {
  DRAWN_MARGIN,
  grownRange,
  type NodeGrid,
  type NodeRange,
  rangeCovers,
  visibleNodes,
} from '../layers/range.js';
import { areaRuns, covers, type NodeRun, squareRuns } from './coverage.js';
import { membersIn, rowsOf } from './rows.js';

/** A place drawn on the map: its node, its size in hexes (0 for a point) and its name. `lit` is the one
 *  the author edits or picks now. */
export interface PlaceMark {
  readonly kind: 'point' | 'area' | 'square';
  readonly hx: number;
  readonly hy: number;
  readonly size: number;
  readonly label: string;
  readonly lit: boolean;
}

/** A route drawn on the map: its nodes joined in walking order, each leg with an arrowhead, its name on
 *  the first node. A lit one, which the author edits or picks now, numbers its nodes, and draws node
 *  `held`, the one under the pointer or in hand, larger. */
export interface RouteMark {
  readonly kind: 'route';
  readonly nodes: readonly { readonly hx: number; readonly hy: number }[];
  readonly label: string;
  readonly lit: boolean;
  readonly held?: number | null;
}

/** A placed member of a group: round for a person or an animal, square for a building or a vehicle, in
 *  its owner's colour, the group's name on its first member. */
export interface MemberMark {
  readonly hx: number;
  readonly hy: number;
  readonly round: boolean;
  readonly colour: number;
  readonly label: string | null;
  readonly lit: boolean;
}

/** What the map shows of the rules (a selected rule draws its places at once,
 *  labelled with their names). */
export interface MapMarks {
  readonly places: readonly PlaceMark[];
  readonly routes: readonly RouteMark[];
  readonly members: readonly MemberMark[];
}

export const NO_MARKS: MapMarks = { places: [], routes: [], members: [] };

/** The look of the marks, in screen px. Editor design values. */
const LINE_HALF_PX = 1;
const LIT_LINE_HALF_PX = 1.6;
const FILL_ALPHA = 0.1;
const LIT_FILL_ALPHA = 0.22;
const INK_ALPHA = 0.55;
const POINT_HALF_W_PX = 6;
const POINT_HALF_H_PX = 7;
const MEMBER_RADIUS_PX = 6;
const OUTLINE_PX = 1.5;
const LIT_OUTLINE_PX = 3;
const HALF = 0.5;
const SHARED_LABEL_GAP = ' · ';
/** A route's node, the one in hand, and the arrowhead of a leg: its length and its half width over it. */
const ROUTE_NODE_RADIUS_PX = 5;
const HELD_NODE_RADIUS_PX = 8;
const ROUTE_HEAD_PX = 9;
const ROUTE_HEAD_SPREAD = 0.6;
/** A leg shorter than this many arrowheads draws none, as the heads would cover it. */
const HEADED_LEG_HEADS = 3;

/** A node's diagonal neighbours across its diamond's edges, top-right first, in the corners' order. */
const ACROSS: readonly (readonly [number, number])[] = [
  [1, -1],
  [1, 1],
  [-1, 1],
  [-1, -1],
];

/** A mark's own drawing at its node, in screen px: a shape, and its name over it. */
interface Badge {
  readonly container: Container;
  readonly shape: Graphics;
  readonly back: Graphics;
  readonly text: BitmapText;
}

/** Where a drawing stands in the view: the nodes drawn over and the zoom its lines are sized for. */
interface Drawn {
  readonly range: NodeRange | null;
  readonly scale: number;
}

/** One set of marks with its own meshes and badges, drawn again only when it changes or the view
 *  leaves what it covers. */
interface Drawing {
  readonly container: Container;
  set(marks: MapMarks): void;
  /** Draw for `range` at `scale` unless the marks and the drawn range already hold. */
  update(range: NodeRange | null, visible: NodeRange | null, scale: number): void;
  destroy(): void;
}

export interface MarksLayer {
  readonly container: Container;
  /** The open rule's marks. */
  show(marks: MapMarks): void;
  /** A place picked, typed or drawn now, apart so it moves without the rest; null for none. */
  preview(mark: PlaceMark | RouteMark | null): void;
  /** After the view moved: `view` is the world box the uncovered part of the screen shows, at `scale`. */
  frame(view: Viewport, scale: number): void;
  /** Whether the marks show: while they do not, nothing is drawn until they do again. */
  setShown(shown: boolean): void;
  /** Where node `(hx, hy)` stands in world px, as its mark is drawn. */
  worldOf(hx: number, hy: number): { readonly x: number; readonly y: number };
  dispose(): void;
}

/**
 * The rules' marks over the map: an area's covered hexes and a square's nodes washed and outlined along
 * their edge, each place's centre a diamond with its name, each group member a dot in its owner's colour.
 * Lines and badges keep their screen size at every zoom; a wash is drawn only over the part of the map
 * the view shows, plus a margin, and an outline only along the nodes at the edge of what a place
 * covers. The preview has a drawing of its own, so a drag redraws only it.
 */
export function createMarksLayer(cells: CellGrid, elevation: ElevationField): MarksLayer {
  const nodes: NodeGrid = nodeBounds(cells);
  const worldOf = (hx: number, hy: number): { readonly x: number; readonly y: number } =>
    nodeCentre(hx, hy, cells);
  const drawing = (): Drawing => createDrawing(cells, nodes, worldOf);
  const base = drawing();
  const preview = drawing();
  const container = new Container();
  container.addChild(base.container, preview.container);
  let shown = true;
  let view: { readonly view: Viewport; readonly scale: number } | null = null;

  const update = (): void => {
    if (!shown || view === null) return;
    const visible = visibleNodes(view.view, elevation.maxLift, nodes);
    const range = visible === null ? null : grownRange(visible, DRAWN_MARGIN, nodes);
    base.update(range, visible, view.scale);
    preview.update(range, visible, view.scale);
  };

  return {
    container,
    show(marks) {
      base.set(marks);
      update();
    },
    preview(mark) {
      preview.set(
        mark === null
          ? NO_MARKS
          : mark.kind === 'route'
            ? { places: [], routes: [mark], members: [] }
            : { places: [mark], routes: [], members: [] },
      );
      update();
    },
    frame(next, scale) {
      view = { view: next, scale };
      update();
    },
    setShown(next) {
      shown = next;
      container.visible = next;
      update();
    },
    worldOf,
    dispose() {
      base.destroy();
      preview.destroy();
      container.destroy({ children: true });
    },
  };
}

function createDrawing(
  cells: CellGrid,
  nodes: NodeGrid,
  worldOf: (hx: number, hy: number) => { readonly x: number; readonly y: number },
): Drawing {
  const container = new Container();
  const fill = new WashMesh();
  const litFill = new WashMesh();
  const ink = new WashMesh();
  const lines = new WashMesh();
  const litLines = new WashMesh();
  const washes = [fill, litFill];
  const outlines = [ink, lines, litLines];
  fill.host.tint = PARCHMENT;
  fill.host.alpha = FILL_ALPHA;
  litFill.host.tint = GOLD;
  litFill.host.alpha = LIT_FILL_ALPHA;
  ink.host.tint = INK;
  ink.host.alpha = INK_ALPHA;
  lines.host.tint = PARCHMENT;
  litLines.host.tint = GOLD;
  const dots = new Container();
  const badges = new Container();
  container.addChild(...[...washes, ...outlines].map((mesh) => mesh.host), dots, badges);
  const pool: Badge[] = [];
  let used = 0;
  // Every member's dot shares the drawing of its shape, colour and light, in screen px.
  const dotPool: Graphics[] = [];
  let dotsUsed = 0;
  const shapes = new Map<string, GraphicsContext>();
  let marks: MapMarks = NO_MARKS;
  /** The members of the marks by their row. */
  let memberRows: ReadonlyMap<number, readonly MemberMark[]> = new Map();
  /** Set when the marks changed since they were last drawn. */
  let stale = true;
  /** The washes depend on the nodes drawn over only; the outlines, dots and badges on the zoom too. */
  let washed: NodeRange | null = null;
  let drawn: Drawn | null = null;
  const corners = new Float32Array(2 * DIAMOND_CORNERS);

  const badge = (): Badge => {
    const existing = pool[used];
    used += 1;
    if (existing !== undefined) {
      existing.container.visible = true;
      return existing;
    }
    const made = {
      container: new Container(),
      shape: new Graphics(),
      back: new Graphics(),
      text: new BitmapText({
        text: '',
        style: { fontFamily: LABEL_FONT, fontSize: LABEL_PX, fontWeight: 'bold', fill: 0xffffff },
      }),
    };
    made.text.anchor.set(HALF);
    made.container.addChild(made.shape, made.back, made.text);
    badges.addChild(made.container);
    pool.push(made);
    return made;
  };

  const placeBadge = (hx: number, hy: number, scale: number, label: string | null, lit: boolean) => {
    const made = badge();
    const at = worldOf(hx, hy);
    made.container.position.set(at.x, at.y);
    made.container.scale.set(1 / scale);
    made.text.text = label ?? '';
    made.text.y = -LABEL_GAP_PX;
    made.back.clear();
    if (label !== null && label !== '') {
      const { width, height } = made.text;
      drawLabelPlate(
        made.back,
        { left: -width * HALF, top: -LABEL_GAP_PX - height * HALF, width, height },
        lit ? WARM_LABEL_BACK : LABEL_BACK,
        lit ? GOLD : null,
      );
    }
    made.text.visible = label !== null;
    return made;
  };

  const shapeOf = (member: MemberMark): GraphicsContext => {
    const key = `${member.round}:${member.colour}:${member.lit}`;
    const known = shapes.get(key);
    if (known !== undefined) return known;
    const made = new GraphicsContext();
    if (member.round) made.circle(0, 0, MEMBER_RADIUS_PX);
    else made.rect(-MEMBER_RADIUS_PX, -MEMBER_RADIUS_PX, 2 * MEMBER_RADIUS_PX, 2 * MEMBER_RADIUS_PX);
    made
      .fill(member.colour)
      .stroke({ color: member.lit ? GOLD : INK, width: member.lit ? LIT_OUTLINE_PX : OUTLINE_PX });
    shapes.set(key, made);
    return made;
  };

  const placeDot = (member: MemberMark, scale: number): void => {
    let dot = dotPool[dotsUsed];
    if (dot === undefined) {
      dot = new Graphics();
      dots.addChild(dot);
      dotPool.push(dot);
    }
    dotsUsed += 1;
    dot.context = shapeOf(member);
    const at = worldOf(member.hx, member.hy);
    dot.position.set(at.x, at.y);
    dot.scale.set(1 / scale);
    dot.visible = true;
  };

  const runsOf = (place: PlaceMark): readonly NodeRun[] => {
    const centre = { hx: place.hx, hy: place.hy };
    return place.kind === 'area'
      ? areaRuns(centre, place.size, nodes)
      : squareRuns(centre, place.size, nodes);
  };

  /** Wash the nodes of `runs` that `range` holds. */
  const washCover = (runs: readonly NodeRun[], range: NodeRange, lit: boolean): void => {
    const wash = lit ? litFill : fill;
    for (const run of runs) {
      if (run.hy < range.y0 || run.hy > range.y1) continue;
      for (let hx = Math.max(run.from, range.x0); hx <= Math.min(run.to, range.x1); hx++) {
        nodeDiamond(hx, run.hy, cells, corners);
        wash.shape.quad(
          corners[0] ?? 0,
          corners[1] ?? 0,
          corners[2] ?? 0,
          corners[3] ?? 0,
          corners[4] ?? 0,
          corners[5] ?? 0,
          corners[6] ?? 0,
          corners[7] ?? 0,
        );
      }
    }
  };

  /**
   * Outline the edges of the nodes of `runs` that `range` holds toward the nodes they leave out. A node's
   * diagonal neighbours lie one node either side of it in the rows above and below, so a node those
   * rows reach past on both sides has none left out, and only the nodes near a run's ends are looked at.
   */
  const outlineCover = (runs: readonly NodeRun[], range: NodeRange, scale: number, lit: boolean): void => {
    const byRow = new Map(runs.map((run) => [run.hy, run]));
    const edge = lit ? litLines : lines;
    const half = (lit ? LIT_LINE_HALF_PX : LINE_HALF_PX) / scale;
    const inkHalf = AREA_INK_HALF_PX / scale;
    const outline = (hx: number, hy: number): void => {
      nodeDiamond(hx, hy, cells, corners);
      const lattice = 2 * hx + (hy & 1);
      let side = 0;
      eachDiamondEdge(corners, (x0, y0, x1, y1) => {
        const [di, dj] = ACROSS[side] ?? [0, 0];
        side += 1;
        const ny = hy + dj;
        const nx = (lattice + di - (ny & 1)) / 2;
        if (covers(byRow, nx, ny)) return;
        lineQuad(ink, x0, y0, x1, y1, inkHalf);
        lineQuad(edge, x0, y0, x1, y1, half);
      });
    };
    const span = (from: number, to: number, hy: number): void => {
      for (let hx = Math.max(from, range.x0); hx <= Math.min(to, range.x1); hx++) outline(hx, hy);
    };
    for (const run of runs) {
      if (run.hy < range.y0 || run.hy > range.y1) continue;
      const above = byRow.get(run.hy - 1);
      const below = byRow.get(run.hy + 1);
      const inner =
        above === undefined || below === undefined
          ? null
          : {
              from: Math.max(above.from, below.from, run.from) + 1,
              to: Math.min(above.to, below.to, run.to) - 1,
            };
      if (inner === null || inner.from > inner.to) span(run.from, run.to, run.hy);
      else {
        span(run.from, inner.from - 1, run.hy);
        span(inner.to + 1, run.to, run.hy);
      }
    }
  };

  /**
   * A route's legs, each a light line over an ink one with an arrowhead at its middle, and its nodes:
   * the first under the route's name, the rest numbered while the route is lit. Drawn whole, whatever the
   * view shows: a route holds few nodes.
   */
  const drawRoute = (route: RouteMark, scale: number): void => {
    const edge = route.lit ? litLines : lines;
    const half = (route.lit ? LIT_LINE_HALF_PX : LINE_HALF_PX) / scale;
    const inkHalf = AREA_INK_HALF_PX / scale;
    const head = ROUTE_HEAD_PX / scale;
    const stroke = (x0: number, y0: number, x1: number, y1: number): void => {
      lineQuad(ink, x0, y0, x1, y1, inkHalf);
      lineQuad(edge, x0, y0, x1, y1, half);
    };
    const at = route.nodes.map(({ hx, hy }) => worldOf(hx, hy));
    for (const [index, from] of at.entries()) {
      const to = at[index + 1];
      if (to === undefined) break;
      stroke(from.x, from.y, to.x, to.y);
      const length = Math.hypot(to.x - from.x, to.y - from.y);
      if (length < HEADED_LEG_HEADS * head) continue;
      const ux = (to.x - from.x) / length;
      const uy = (to.y - from.y) / length;
      const tipX = (from.x + to.x) * HALF + ux * head * HALF;
      const tipY = (from.y + to.y) * HALF + uy * head * HALF;
      const backX = tipX - ux * head;
      const backY = tipY - uy * head;
      const side = head * ROUTE_HEAD_SPREAD;
      stroke(backX - uy * side, backY + ux * side, tipX, tipY);
      stroke(backX + uy * side, backY - ux * side, tipX, tipY);
    }
    for (const [index, { hx, hy }] of route.nodes.entries()) {
      const label = index === 0 ? route.label : route.lit ? String(index + 1) : null;
      const held = route.held === index;
      placeBadge(hx, hy, scale, label, route.lit)
        .shape.clear()
        .circle(0, 0, held ? HELD_NODE_RADIUS_PX : ROUTE_NODE_RADIUS_PX)
        .fill(route.lit ? GOLD : PARCHMENT)
        .stroke({ color: INK, width: held ? LIT_OUTLINE_PX : OUTLINE_PX });
    }
  };

  const wash = (range: NodeRange | null): void => {
    for (const mesh of washes) mesh.shape.clear();
    if (range !== null) {
      for (const place of marks.places)
        if (place.kind !== 'point') washCover(runsOf(place), range, place.lit);
    }
    for (const mesh of washes) mesh.commit();
    washed = range;
  };

  const outlineAndDot = (range: NodeRange | null, scale: number): void => {
    for (const mesh of outlines) mesh.shape.clear();
    for (const each of pool) each.container.visible = false;
    used = 0;
    for (const dot of dotPool) dot.visible = false;
    dotsUsed = 0;
    // Places with one centre share one badge, their names joined.
    const centres = new Map<string, { hx: number; hy: number; labels: string[]; lit: boolean }>();
    for (const place of marks.places) {
      if (range !== null && place.kind !== 'point') outlineCover(runsOf(place), range, scale, place.lit);
      const key = `${place.hx},${place.hy}`;
      const centre = centres.get(key) ?? { hx: place.hx, hy: place.hy, labels: [], lit: false };
      if (!centre.labels.includes(place.label)) centre.labels.push(place.label);
      centre.lit ||= place.lit;
      centres.set(key, centre);
    }
    for (const { hx, hy, labels, lit } of centres.values()) {
      placeBadge(hx, hy, scale, labels.join(SHARED_LABEL_GAP), lit)
        .shape.clear()
        .poly([0, -POINT_HALF_H_PX, POINT_HALF_W_PX, 0, 0, POINT_HALF_H_PX, -POINT_HALF_W_PX, 0])
        .fill(lit ? GOLD : PARCHMENT)
        .stroke({ color: INK, width: OUTLINE_PX });
    }
    for (const route of marks.routes) drawRoute(route, scale);
    for (const member of range === null ? [] : membersIn(memberRows, range)) {
      placeDot(member, scale);
      if (member.label !== null)
        placeBadge(member.hx, member.hy, scale, member.label, member.lit).shape.clear();
    }
    for (const mesh of outlines) mesh.commit();
    drawn = { range, scale };
  };

  return {
    container,
    set(next) {
      if (next === marks) return;
      marks = next;
      memberRows = rowsOf(next.members);
      stale = true;
    },
    update(range, visible, scale) {
      const covered = (held: NodeRange | null): boolean =>
        visible === null || (held !== null && rangeCovers(held, visible));
      const washHolds = !stale && drawn !== null && covered(washed);
      if (!washHolds) wash(range);
      if (!washHolds || drawn?.scale !== scale) outlineAndDot(washed, scale);
      stale = false;
    },
    destroy() {
      for (const mesh of [...washes, ...outlines]) mesh.destroy();
      for (const shape of shapes.values()) shape.destroy();
      container.destroy({ children: true });
    },
  };
}
