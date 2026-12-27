import {
  COLUMN_STEP,
  type Region,
  type RegionPlace,
  ROW_STEP,
  regionSteps,
  regionVertex,
  TRIANGLE_CORNERS,
  vertexIndexAt,
} from '@open-northland/editor/model';
import { TRIANGLES } from '@open-northland/editor/terrain';
import {
  elevationLiftPerUnit,
  makeElevationField,
  REFUSED_TINT,
  TILE_HALF_H,
  TILE_HALF_W,
  type Viewport,
} from '@open-northland/render';
import { type CellBox, cellNode } from '@open-northland/render/data';
import { BitmapText, Container, Graphics, Mesh, MeshGeometry, type Texture } from 'pixi.js';
import { type CellGrid, groundPoint } from '../../../layers/cells.js';
import { paletteTexture } from '../../../layers/flat.js';
import { AREA_INK_HALF_PX, createTwoToneLine } from '../../../layers/lines.js';
import {
  drawLabelPlate,
  GOLD,
  INK,
  LABEL_FONT,
  LABEL_GAP_PX,
  LABEL_PAD_X_PX,
  LABEL_PX,
  LIGHT,
  NOTE_EDGE,
  REFUSED_EDGE,
  UNTINTED,
  WARM_LABEL_BACK,
} from '../../../layers/map-label.js';
import { UNDRAWN_TRIANGLE } from './region-colours.js';

/** What the region tool shows on the map: the selected cells with a word beside them, and the ghost
 *  of the clipboard where a click would put it, with what the click does or why it does nothing. */
export interface RegionOverlayView {
  readonly selection: { readonly cells: CellBox; readonly note: string | null } | null;
  readonly ghost: {
    readonly region: Region;
    /** Each triangle's colour, A and B of each vertex: 0xRRGGBB. */
    readonly colours: Uint32Array;
    /** How far above its own heights the region lands, in height units: a paste „Bez tła” stands on
     *  the ground it lands on. */
    readonly raise: number;
    readonly place: RegionPlace;
    readonly label: string;
    readonly refused: boolean;
    /** The node under the pointer, which the label stands under. */
    readonly pointer: { readonly hx: number; readonly hy: number };
  } | null;
}

export interface RegionOverlay {
  readonly container: Container;
  show(view: RegionOverlayView | null): void;
  /** The view moved: `view` is the world box the uncovered part of the screen shows, at `scale`. */
  frame(view: Viewport, scale: number): void;
  /** The ground was drawn again: the selection takes its lift. */
  groundDrawn(): void;
  dispose(): void;
}

/** The look in screen px, after the weather areas' frames and the object ghost. Editor design values. */
const SELECTION_LINE = { light: GOLD, lightHalfPx: 1.25, inkHalfPx: AREA_INK_HALF_PX };
const GHOST_LINE = { light: LIGHT, lightHalfPx: 1, inkHalfPx: AREA_INK_HALF_PX };
const GHOST_ALPHA = 0.72;
const REFUSED_ALPHA = 0.4;
const MARKER_HALF = { x: 6, y: 3.5 } as const;
/** An object's mark is dark, a unit's light on a dark edge. */
const OBJECT_MARK = INK;
const UNIT_MARK = LIGHT;
const MARK_EDGE_WIDTH = 1;
const HALF = 0.5;
/** A drawn ghost reaches this share of the view past each side, so a move redraws it only now and then. */
const DRAWN_MARGIN = 0.25;
/** World px a step of the region's lattice spans: half a node across, a node row down. */
const STEP_X = TILE_HALF_W / 2;
const STEP_Y = TILE_HALF_H / 2;
const XY = 2;
const CORNERS = 3;
const TEXEL_CENTRE = 0.5;
/** The region's rows and columns a ghost draws. */
interface Window {
  readonly minRow: number;
  readonly maxRow: number;
  readonly minColumn: number;
  readonly maxColumn: number;
}

/** A word on the map at its screen size, in a framed box that hangs under its point. */
interface Badge {
  readonly container: Container;
  /** Show `text` under world point `at`, its frame `edge`, kept inside `view`; null hides it. */
  show(
    text: string | null,
    edge: number,
    at: readonly [number, number] | null,
    view: Viewport | null,
    scale: number,
  ): void;
}

function createBadge(): Badge {
  const container = new Container();
  const back = new Graphics();
  const label = new BitmapText({
    text: '',
    style: { fontFamily: LABEL_FONT, fontSize: LABEL_PX, fill: LIGHT },
  });
  label.anchor.set(HALF, 0);
  container.addChild(back, label);
  return {
    container,
    show(text, edge, at, view, scale) {
      container.visible = text !== null && at !== null;
      if (text === null || at === null) return;
      if (label.text !== text) label.text = text;
      label.position.set(0, LABEL_GAP_PX);
      drawLabelPlate(
        back,
        { left: -label.width * HALF, top: LABEL_GAP_PX, width: label.width, height: label.height },
        WARM_LABEL_BACK,
        edge,
      );
      container.scale.set(1 / scale);
      const [x, y] = at;
      // The word stays inside the view.
      const reach = (label.width * HALF + LABEL_PAD_X_PX) / scale;
      container.position.set(
        view === null ? x : Math.min(Math.max(x, view.minX + reach), view.maxX - reach),
        y,
      );
    },
  };
}

/**
 * The region tool's marks over the map: a gold frame round the selected
 * cells on the ground, and the clipboard's ghost, its ground in flat colours at its own heights with
 * a mark on each object and unit, a frame round it and a word under the pointer, red where a click
 * pastes nothing. The ghost draws only the part of the region the view shows; moving it moves its
 * drawing, and draws again only when the view needs a part it does not hold.
 */
export function createRegionOverlay(cells: CellGrid): RegionOverlay {
  const container = new Container();
  const selection = createTwoToneLine(SELECTION_LINE);
  const ghost = new Container();
  const frameLine = createTwoToneLine(GHOST_LINE);
  const marks = new Graphics();
  // The ghost's word at the pointer and the selection's note at its corner, each in sight of the other.
  const ghostBadge = createBadge();
  const noteBadge = createBadge();
  ghost.addChild(frameLine.container, marks);
  container.addChild(selection.container, ghost, noteBadge.container, ghostBadge.container);
  let shown: RegionOverlayView | null = null;
  let view: Viewport | null = null;
  let scale = 1;
  let mesh: Mesh | null = null;
  /** The ghost's palette as texels and its texture, made once for a copy's colours. */
  let palette: { colours: Uint32Array; slots: ReadonlyMap<number, number>; texture: Texture } | null = null;
  /** What the ghost's drawing holds: its region and colours, the part it drew, and the scale of its frame. */
  let drawn: { region: Region; colours: Uint32Array; window: Window; scale: number } | null = null;

  const point = new Float32Array(XY);
  const groundAt = (column: number, row: number): readonly [number, number] => {
    groundPoint(cellNode(column, row), cells, point, 0);
    return [point[0] ?? 0, point[1] ?? 0];
  };
  /** The frame round the selected cells, along their outer vertices as the ground lifts them, the part
   *  the view shows. */
  const drawSelection = (): void => {
    selection.clear();
    const box = shown?.selection?.cells;
    if (box !== undefined) {
      const ring: [number, number][] = [];
      for (let column = box.minCol; column <= box.maxCol; column++) ring.push([column, box.minRow]);
      for (let row = box.minRow + 1; row <= box.maxRow; row++) ring.push([box.maxCol, row]);
      for (let column = box.maxCol - 1; column >= box.minCol; column--) ring.push([column, box.maxRow]);
      for (let row = box.maxRow - 1; row > box.minRow; row--) ring.push([box.minCol, row]);
      ring.push([box.minCol, box.minRow]);
      let last = groundAt(...(ring[0] ?? [0, 0]));
      for (const [column, row] of ring.slice(1)) {
        const next = groundAt(column, row);
        if (seen(last) || seen(next)) selection.segment(last[0], last[1], next[0], next[1], scale);
        last = next;
      }
    }
    selection.commit();
  };
  const seen = ([x, y]: readonly [number, number]): boolean =>
    view === null || (x >= view.minX && x <= view.maxX && y >= view.minY && y <= view.maxY);

  /** The region's rows and columns the view shows at the ghost's place, with a margin, or null for none. */
  const windowOf = (region: Region, place: RegionPlace, margin: number): Window | null => {
    if (view === null) return null;
    const [width, height] = [view.maxX - view.minX, view.maxY - view.minY];
    const [x, y] = [place.u * STEP_X, place.v * STEP_Y];
    const steps = {
      minU: (view.minX - width * margin - x) / STEP_X,
      maxU: (view.maxX + width * margin - x) / STEP_X,
      minV: (view.minY - height * margin - y) / STEP_Y,
      // A lifted vertex shows above its row.
      maxV: (view.maxY + height * margin + liftsOf(region).most - y) / STEP_Y,
    };
    const window = {
      minRow: Math.max(0, Math.floor(steps.minV / ROW_STEP) - 1),
      maxRow: Math.min(region.rows - 1, Math.ceil(steps.maxV / ROW_STEP) + 1),
      minColumn: Math.max(0, Math.floor(steps.minU / COLUMN_STEP) - 1),
      maxColumn: Math.min(region.columns - 1, Math.ceil(steps.maxU / COLUMN_STEP) + 1),
    };
    return window.minRow > window.maxRow || window.minColumn > window.maxColumn ? null : window;
  };
  const covers = (outer: Window, inner: Window): boolean =>
    outer.minRow <= inner.minRow &&
    outer.maxRow >= inner.maxRow &&
    outer.minColumn <= inner.minColumn &&
    outer.maxColumn >= inner.maxColumn;

  /** The ghost's drawing of `window` of `region`: its triangles, its marks and its frame. */
  const drawGhost = (region: Region, colours: Uint32Array, window: Window, refused: boolean): void => {
    const lift = liftsOf(region).each;
    if (palette?.colours !== colours) {
      palette?.texture.destroy(true);
      const distinct = [...new Set(colours)];
      palette = {
        colours,
        slots: new Map(
          distinct.map((colour, at) => [colour, (at + TEXEL_CENTRE) / Math.max(1, distinct.length)]),
        ),
        texture: paletteTexture(distinct),
      };
    }
    const { slots, texture } = palette;
    const positions: number[] = [];
    const uvs: number[] = [];
    const corner = (u: number, v: number): readonly [number, number] => {
      const at = vertexIndexAt(region, u, v);
      return [u * STEP_X, v * STEP_Y - (at < 0 ? 0 : (lift[at] ?? 0))];
    };
    for (let row = window.minRow; row <= window.maxRow; row++) {
      for (let column = window.minColumn; column <= window.maxColumn; column++) {
        const [u, v] = regionVertex(region, row, column);
        const at = row * region.columns + column;
        for (const [slot, triangle] of (['a', 'b'] as const).entries()) {
          const corners = TRIANGLE_CORNERS[triangle].map(([du, dv]) => [u + du, v + dv] as const);
          if (corners.some(([cu, cv]) => vertexIndexAt(region, cu, cv) < 0)) continue;
          if (colours[at * TRIANGLES + slot] === UNDRAWN_TRIANGLE) continue;
          const texel = slots.get(colours[at * TRIANGLES + slot] ?? 0) ?? TEXEL_CENTRE;
          for (const [cu, cv] of corners) {
            positions.push(...corner(cu, cv));
            uvs.push(texel, TEXEL_CENTRE);
          }
        }
      }
    }
    mesh?.destroy();
    const count = positions.length / XY;
    mesh = new Mesh({
      geometry: new MeshGeometry({
        positions: Float32Array.from(positions),
        uvs: Float32Array.from(uvs),
        indices: Uint32Array.from({ length: count }, (_, index) => index),
      }),
      texture,
    });
    mesh.tint = refused ? REFUSED_TINT : UNTINTED;
    ghost.addChildAt(mesh, 0);
    if (count % CORNERS !== 0) throw new Error('region overlay: a triangle lost a corner');

    marks.clear();
    const inWindow = (at: number): readonly [number, number] | null => {
      const [u, v] = regionSteps(region, at);
      const row = Math.round(v / ROW_STEP);
      if (row < window.minRow || row > window.maxRow) return null;
      const column = Math.round(u / COLUMN_STEP);
      if (column < window.minColumn || column > window.maxColumn) return null;
      const near = vertexIndexAt(region, ...regionVertex(region, row, Math.min(column, region.columns - 1)));
      return [u * STEP_X, v * STEP_Y - (lift[near] ?? 0)];
    };
    const diamond = (x: number, y: number): void => {
      marks.poly([x, y - MARKER_HALF.y, x + MARKER_HALF.x, y, x, y + MARKER_HALF.y, x - MARKER_HALF.x, y]);
    };
    for (const at of region.nodes.objects.at) {
      const xy = inWindow(at);
      if (xy !== null) diamond(...xy);
    }
    marks.fill({ color: OBJECT_MARK });
    for (const { at } of region.units) {
      const xy = inWindow(at);
      if (xy !== null) diamond(...xy);
    }
    marks.fill({ color: UNIT_MARK }).stroke({ color: INK, width: MARK_EDGE_WIDTH });
    drawFrame(region, lift, window);
  };

  /** The ghost's frame along the region's outer vertices, inside `window`. */
  const drawFrame = (region: Region, lift: Float32Array, window: Window): void => {
    frameLine.clear();
    const at = (row: number, column: number): readonly [number, number] => {
      const [u, v] = regionVertex(region, row, column);
      return [u * STEP_X, v * STEP_Y - (lift[row * region.columns + column] ?? 0)];
    };
    const edge = (from: readonly [number, number], to: readonly [number, number]) =>
      frameLine.segment(from[0], from[1], to[0], to[1], scale);
    const [first, last] = [0, region.columns - 1];
    for (
      let column = Math.max(first, window.minColumn);
      column < Math.min(last, window.maxColumn);
      column++
    ) {
      edge(at(0, column), at(0, column + 1));
      edge(at(region.rows - 1, column), at(region.rows - 1, column + 1));
    }
    for (let row = Math.max(0, window.minRow); row < Math.min(region.rows - 1, window.maxRow); row++) {
      edge(at(row, first), at(row + 1, first));
      edge(at(row, last), at(row + 1, last));
    }
    frameLine.commit();
  };

  /** The ghost's word under the pointer, refused or not, and the selection's note under its corner. */
  const drawBadges = (): void => {
    const shownGhost = shown?.ghost ?? null;
    const note = shown?.selection?.note ?? null;
    const cells = shown?.selection?.cells;
    noteBadge.show(
      note,
      NOTE_EDGE,
      cells === undefined ? null : groundAt(cells.minCol, cells.minRow),
      view,
      scale,
    );
    ghostBadge.show(
      shownGhost?.label ?? null,
      shownGhost?.refused === true ? REFUSED_EDGE : NOTE_EDGE,
      shownGhost === null
        ? null
        : groundAt(Math.floor(shownGhost.pointer.hx / 2), Math.floor(shownGhost.pointer.hy / 2)),
      view,
      scale,
    );
  };

  /** The ghost where it stands now: moved, and drawn again where the view needs a part it lacks. */
  const placeGhost = (): void => {
    const shownGhost = shown?.ghost ?? null;
    ghost.visible = shownGhost !== null;
    if (shownGhost === null) return;
    const { region, colours, place, refused } = shownGhost;
    ghost.position.set(place.u * STEP_X, place.v * STEP_Y - shownGhost.raise * elevationLiftPerUnit());
    ghost.alpha = refused ? REFUSED_ALPHA : GHOST_ALPHA;
    if (mesh !== null) mesh.tint = refused ? REFUSED_TINT : UNTINTED;
    const needed = windowOf(region, place, 0);
    if (needed === null) return;
    if (
      drawn !== null &&
      drawn.region === region &&
      drawn.colours === colours &&
      drawn.scale === scale &&
      covers(drawn.window, needed)
    )
      return;
    const window = windowOf(region, place, DRAWN_MARGIN) ?? needed;
    drawGhost(region, colours, window, refused);
    drawn = { region, colours, window, scale };
  };

  return {
    container,
    show(next) {
      const selectionChanged = next?.selection?.cells !== shown?.selection?.cells;
      shown = next;
      if (selectionChanged) drawSelection();
      placeGhost();
      drawBadges();
    },
    frame(next, nextScale) {
      view = next;
      scale = nextScale;
      drawSelection();
      placeGhost();
      drawBadges();
    },
    groundDrawn() {
      drawSelection();
      drawBadges();
    },
    dispose() {
      mesh?.destroy();
      palette?.texture.destroy(true);
      selection.dispose();
      frameLine.dispose();
      container.destroy({ children: true });
    },
  };
}

/** The lift of each of the region's vertices at its own height in world px, and the most of them. */
const lifts = new WeakMap<Region, { readonly each: Float32Array; readonly most: number }>();
function liftsOf(region: Region): { readonly each: Float32Array; readonly most: number } {
  let known = lifts.get(region);
  if (known === undefined) {
    const field = makeElevationField(Array.from(region.vertices.elevation), region.columns, region.rows);
    const each = Float32Array.from({ length: region.columns * region.rows }, (_, at) =>
      field.liftAt(at % region.columns, Math.floor(at / region.columns)),
    );
    known = { each, most: field.maxLift };
    lifts.set(region, known);
  }
  return known;
}
