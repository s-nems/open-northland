import { type ElevationField, type Viewport, WashMesh } from '@open-northland/render';
import { BitmapText, Container, Graphics } from 'pixi.js';
import { nodeBounds } from '../../../view/picking.js';
import type { CellGrid } from '../layers/cells.js';
import { DIAMOND_CORNERS, eachDiamondEdge, nodeDiamond } from '../layers/grid.js';
import { lineQuad } from '../layers/lines.js';
import { grownRange, type NodeGrid, type NodeRange, rangeCovers, visibleNodes } from '../layers/range.js';
import { areaRuns, covers, type NodeRun, squareRuns } from './coverage.js';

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

/** What the map shows of the rules (UI.md "Opened rule": a selected rule draws its places at once,
 *  labelled with their names). */
export interface MapMarks {
  readonly places: readonly PlaceMark[];
  readonly members: readonly MemberMark[];
}

export const NO_MARKS: MapMarks = { places: [], members: [] };

/** The look of the marks, in screen px. Editor design values after the mockup's marks. */
const GOLD = 0xffe9a8;
const PARCHMENT = 0xf6ecd4;
const INK = 0x14110c;
const LABEL_BACK = 0x0f1512;
const LIT_LABEL_BACK = 0x3a2c10;
const LINE_HALF_PX = 1;
const LIT_LINE_HALF_PX = 1.6;
const INK_HALF_PX = 2.2;
const FILL_ALPHA = 0.1;
const LIT_FILL_ALPHA = 0.22;
const INK_ALPHA = 0.55;
const POINT_HALF_W_PX = 6;
const POINT_HALF_H_PX = 7;
const MEMBER_RADIUS_PX = 5;
const OUTLINE_PX = 1.5;
const LIT_OUTLINE_PX = 3;
const LABEL_FONT = 'Alegreya Sans, sans-serif';
const LABEL_PX = 13;
const LABEL_PAD_X_PX = 5;
const LABEL_PAD_Y_PX = 2;
const LABEL_GAP_PX = 16;
const LABEL_BACK_ALPHA = 0.85;
const HALF = 0.5;
/** The marks are drawn this share of the view past each side, so a pan redraws them now and then. */
const DRAWN_MARGIN = 0.25;

/** A node's diagonal neighbours across its diamond's edges, top-right first, in the corners' order. */
const ACROSS: readonly (readonly [number, number])[] = [
  [1, -1],
  [1, 1],
  [-1, 1],
  [-1, -1],
];

interface Drawn {
  readonly range: NodeRange;
  readonly scale: number;
}

/** A mark's own drawing at its node, in screen px: a shape, and its name over it. */
interface Badge {
  readonly container: Container;
  readonly shape: Graphics;
  readonly back: Graphics;
  readonly text: BitmapText;
}

export interface MarksLayer {
  readonly container: Container;
  show(marks: MapMarks): void;
  /** After the view moved: `view` is the world box the uncovered part of the screen shows, at `scale`. */
  frame(view: Viewport, scale: number): void;
  dispose(): void;
}

/**
 * The rules' marks over the map: an area's covered hexes and a square's nodes washed and outlined along
 * their edge, each place's centre a diamond with its name, each group member a dot in its owner's colour.
 * Lines and badges keep their screen size at every zoom; a wash is drawn only over the part of the map
 * the view shows, plus a margin.
 */
export function createMarksLayer(cells: CellGrid, elevation: ElevationField): MarksLayer {
  const nodes: NodeGrid = nodeBounds(cells);
  const container = new Container();
  const fill = new WashMesh();
  const litFill = new WashMesh();
  const ink = new WashMesh();
  const lines = new WashMesh();
  const litLines = new WashMesh();
  fill.host.tint = PARCHMENT;
  fill.host.alpha = FILL_ALPHA;
  litFill.host.tint = GOLD;
  litFill.host.alpha = LIT_FILL_ALPHA;
  ink.host.tint = INK;
  ink.host.alpha = INK_ALPHA;
  lines.host.tint = PARCHMENT;
  litLines.host.tint = GOLD;
  const badges = new Container();
  container.addChild(fill.host, litFill.host, ink.host, lines.host, litLines.host, badges);
  const pool: Badge[] = [];
  let used = 0;
  let marks: MapMarks = NO_MARKS;
  let view: { readonly view: Viewport; readonly scale: number } | null = null;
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

  /** The node's centre in world px, lifted as the ground lifts it. */
  const centreOf = (hx: number, hy: number): { x: number; y: number } => {
    nodeDiamond(hx, hy, cells, corners);
    return { x: corners[0] ?? 0, y: ((corners[1] ?? 0) + (corners[5] ?? 0)) / 2 };
  };

  const placeBadge = (hx: number, hy: number, scale: number, label: string | null, lit: boolean) => {
    const made = badge();
    const at = centreOf(hx, hy);
    made.container.position.set(at.x, at.y);
    made.container.scale.set(1 / scale);
    made.text.text = label ?? '';
    made.text.y = -LABEL_GAP_PX;
    made.back.clear();
    if (label !== null && label !== '') {
      const w = made.text.width + 2 * LABEL_PAD_X_PX;
      const h = made.text.height + 2 * LABEL_PAD_Y_PX;
      made.back
        .rect(-w / 2, -LABEL_GAP_PX - h / 2, w, h)
        .fill({ color: lit ? LIT_LABEL_BACK : LABEL_BACK, alpha: LABEL_BACK_ALPHA });
      if (lit) made.back.stroke({ color: GOLD, width: 1 });
    }
    made.text.visible = label !== null;
    return made;
  };

  /** Wash and outline the nodes of `runs` that `range` holds. */
  const drawCover = (runs: readonly NodeRun[], range: NodeRange, scale: number, lit: boolean): void => {
    const byRow = new Map(runs.map((run) => [run.hy, run]));
    const wash = lit ? litFill : fill;
    const edge = lit ? litLines : lines;
    const half = (lit ? LIT_LINE_HALF_PX : LINE_HALF_PX) / scale;
    const inkHalf = INK_HALF_PX / scale;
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
        const lattice = 2 * hx + (run.hy & 1);
        let side = 0;
        eachDiamondEdge(corners, (x0, y0, x1, y1) => {
          const [di, dj] = ACROSS[side] ?? [0, 0];
          side += 1;
          const ny = run.hy + dj;
          const nx = (lattice + di - (ny & 1)) / 2;
          if (covers(byRow, nx, ny)) return;
          lineQuad(ink, x0, y0, x1, y1, inkHalf);
          lineQuad(edge, x0, y0, x1, y1, half);
        });
      }
    }
  };

  const redraw = (shown: Viewport, scale: number): void => {
    for (const mesh of [fill, litFill, ink, lines, litLines]) mesh.shape.clear();
    for (const each of pool) each.container.visible = false;
    used = 0;
    const visible = visibleNodes(shown, elevation.maxLift, nodes);
    const range = visible === null ? null : grownRange(visible, DRAWN_MARGIN, nodes);
    drawn = range === null ? null : { range, scale };
    for (const place of marks.places) {
      if (range !== null && place.kind !== 'point') {
        const centre = { hx: place.hx, hy: place.hy };
        const runs =
          place.kind === 'area' ? areaRuns(centre, place.size, nodes) : squareRuns(centre, place.size, nodes);
        drawCover(runs, range, scale, place.lit);
      }
      const made = placeBadge(place.hx, place.hy, scale, place.label, place.lit);
      made.shape
        .clear()
        .poly([0, -POINT_HALF_H_PX, POINT_HALF_W_PX, 0, 0, POINT_HALF_H_PX, -POINT_HALF_W_PX, 0])
        .fill(place.lit ? GOLD : PARCHMENT)
        .stroke({ color: INK, width: OUTLINE_PX });
    }
    for (const member of marks.members) {
      const made = placeBadge(member.hx, member.hy, scale, member.label, member.lit);
      made.shape.clear();
      if (member.round) made.shape.circle(0, 0, MEMBER_RADIUS_PX);
      else made.shape.rect(-MEMBER_RADIUS_PX, -MEMBER_RADIUS_PX, 2 * MEMBER_RADIUS_PX, 2 * MEMBER_RADIUS_PX);
      made.shape
        .fill(member.colour)
        .stroke({ color: member.lit ? GOLD : INK, width: member.lit ? LIT_OUTLINE_PX : OUTLINE_PX });
    }
    for (const mesh of [fill, litFill, ink, lines, litLines]) mesh.commit();
  };

  return {
    container,
    show(next) {
      marks = next;
      if (view !== null) redraw(view.view, view.scale);
    },
    frame(shown, scale) {
      view = { view: shown, scale };
      const visible = visibleNodes(shown, elevation.maxLift, nodes);
      const still =
        drawn !== null && drawn.scale === scale && visible !== null && rangeCovers(drawn.range, visible);
      if (!still) redraw(shown, scale);
    },
    dispose() {
      for (const mesh of [fill, litFill, ink, lines, litLines]) mesh.destroy();
      container.destroy({ children: true });
    },
  };
}
