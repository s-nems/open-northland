import type { NodeFactsAnswer } from '@open-northland/sim';
import { CanvasSource, Container, Mesh, MeshGeometry, Texture } from 'pixi.js';
import { GRID_FROM_ZOOM, TAKEN_RIM } from './catalogue.js';
import type { CellGrid } from './cells.js';
import { DIAMOND_CORNERS, nodeDiamond } from './grid.js';
import { type HexTake, hexTakeOf } from './hexes.js';
import { NODE_STEP_X, NODE_STEP_Y, type NodeRange } from './range.js';

/** „Zajęte hexy” in screen px: an outline inset into the hex, a dark line under a
 *  pale one, solid over a faint dark fill on a hex an object's walk body blocks and dashed on a hex an
 *  object keeps free or stands on. Editor design values. */
const INSET_PX = 1.5;
const INK_PX = 3.5;
const RIM_PX = 1.5;
const DASH_PX = 4;
const GAP_PX = 3;
const INK = '#14110c';
const FILL = 'rgb(20 17 12 / 0.35)';
const HEX_DIGITS = 6;

/** Texels a side of an outline's glyph: the square a hex's diamond maps onto, top, right, bottom and
 *  left corner onto the square's corners in turn, so the square's sides are the diamond's edges. */
const GLYPH_TEXELS = 128;
/** World px of a diamond's edge, which a glyph's side spans. */
const EDGE_WORLD_PX = Math.hypot(NODE_STEP_X / 2, NODE_STEP_Y);
/** The zooms the glyphs are drawn for, from the grid's up by half a doubling each: a view takes those
 *  of the closest zoom at or under its own, so its lines stay within a half doubling of their size. */
const GLYPH_ZOOM_STEP = Math.SQRT2;
const GLYPH_ZOOMS = 7;
const XY = 2;
const QUAD_INDICES = [0, 1, 2, 0, 2, 3] as const;
/** A glyph's square corners, in the order {@link nodeDiamond} writes the diamond's. */
const GLYPH_UVS = [0, 0, 1, 0, 1, 1, 0, 1] as const;

/** The buffers of `count` glyph quads. */
interface Quads {
  readonly positions: Float32Array;
  readonly uvs: Float32Array;
  readonly indices: Uint32Array;
}

function quads(count: number): Quads {
  return {
    positions: new Float32Array(count * XY * DIAMOND_CORNERS),
    uvs: new Float32Array(count * XY * DIAMOND_CORNERS),
    indices: new Uint32Array(count * QUAD_INDICES.length),
  };
}

/** Quad `at` of `into`: the diamond's `corners` sampling the whole glyph. */
function writeQuad(into: Quads, at: number, corners: Float32Array): void {
  into.positions.set(corners, at * XY * DIAMOND_CORNERS);
  into.uvs.set(GLYPH_UVS, at * XY * DIAMOND_CORNERS);
  for (let i = 0; i < QUAD_INDICES.length; i++) {
    into.indices[at * QUAD_INDICES.length + i] = at * DIAMOND_CORNERS + (QUAD_INDICES[i] ?? 0);
  }
}

function meshGeometry({ positions, uvs, indices }: Quads): MeshGeometry {
  return new MeshGeometry({ positions, uvs, indices });
}

/** The glyph's outline as a square path inset into `side` texels, its strokes centred on the path. */
function drawGlyph(context: CanvasRenderingContext2D, side: number, zoom: number, take: HexTake): void {
  const texelsPerPx = side / EDGE_WORLD_PX / zoom;
  const inset = (INSET_PX + INK_PX / 2) * texelsPerPx;
  const edge = side - 2 * inset;
  if (take === 'blocks') {
    context.fillStyle = FILL;
    context.fillRect(inset, inset, edge, edge);
  }
  context.setLineDash(take === 'blocks' ? [] : [DASH_PX * texelsPerPx, GAP_PX * texelsPerPx]);
  for (const [colour, width] of [
    [INK, INK_PX],
    [`#${TAKEN_RIM.toString(16).padStart(HEX_DIGITS, '0')}`, RIM_PX],
  ] as const) {
    context.strokeStyle = colour;
    context.lineWidth = width * texelsPerPx;
    context.strokeRect(inset, inset, edge, edge);
  }
}

function glyphTexture(zoom: number, take: HexTake): Texture {
  const canvas = document.createElement('canvas');
  canvas.width = GLYPH_TEXELS;
  canvas.height = GLYPH_TEXELS;
  const context = canvas.getContext('2d');
  if (context !== null) drawGlyph(context, GLYPH_TEXELS, zoom, take);
  return new Texture({ source: new CanvasSource({ resource: canvas, autoGenerateMipmaps: true }) });
}

/** The step of {@link GLYPH_ZOOMS} whose glyphs a view at `scale` takes. */
function glyphStep(scale: number): number {
  const step = Math.floor(Math.log(scale / GRID_FROM_ZOOM) / Math.log(GLYPH_ZOOM_STEP));
  return Math.min(GLYPH_ZOOMS - 1, Math.max(0, step));
}

/**
 * „Zajęte hexy”: the outline of every hex of the range an object takes, one quad a hex through the ground's
 * lift, textured with a glyph drawn at the view's zoom, so a zoom swaps the glyphs and redraws nothing.
 */
export interface OccupiedLayer {
  readonly container: Container;
  draw(range: NodeRange): void;
  /** Size the lines for `scale`. */
  setZoom(scale: number): void;
  dispose(): void;
}

export function createOccupiedLayer(cells: CellGrid, hexesNow: () => NodeFactsAnswer): OccupiedLayer {
  /** The glyphs of each zoom step, drawn on the first ask. */
  const glyphs = new Map<number, { readonly blocks: Texture; readonly taken: Texture }>();
  let step = 0;
  const glyphsOf = (at: number) => {
    let held = glyphs.get(at);
    if (held === undefined) {
      const zoom = GRID_FROM_ZOOM * GLYPH_ZOOM_STEP ** at;
      held = { blocks: glyphTexture(zoom, 'blocks'), taken: glyphTexture(zoom, 'keeps') };
      glyphs.set(at, held);
    }
    return held;
  };
  const container = new Container();
  let meshes: { readonly blocks: Mesh; readonly taken: Mesh } | null = null;
  const corners = new Float32Array(XY * DIAMOND_CORNERS);

  /** One quad a hex of `range` an object takes, the bodies apart from the rest. */
  const geometries = (range: NodeRange): { readonly blocks: MeshGeometry; readonly taken: MeshGeometry } => {
    const hexes = hexesNow();
    let bodies = 0;
    let others = 0;
    for (let hy = range.y0; hy <= range.y1; hy++) {
      for (let hx = range.x0; hx <= range.x1; hx++) {
        const take = hexTakeOf(hexes.facts[hy * hexes.width + hx] ?? 0);
        if (take === 'blocks') bodies++;
        else if (take !== null) others++;
      }
    }
    const blocks = quads(bodies);
    const taken = quads(others);
    bodies = 0;
    others = 0;
    for (let hy = range.y0; hy <= range.y1; hy++) {
      for (let hx = range.x0; hx <= range.x1; hx++) {
        const take = hexTakeOf(hexes.facts[hy * hexes.width + hx] ?? 0);
        if (take === null) continue;
        nodeDiamond(hx, hy, cells, corners);
        if (take === 'blocks') writeQuad(blocks, bodies++, corners);
        else writeQuad(taken, others++, corners);
      }
    }
    return { blocks: meshGeometry(blocks), taken: meshGeometry(taken) };
  };

  return {
    container,
    draw(range) {
      const { blocks, taken } = geometries(range);
      if (meshes === null) {
        const held = glyphsOf(step);
        meshes = {
          blocks: new Mesh({ geometry: blocks, texture: held.blocks }),
          taken: new Mesh({ geometry: taken, texture: held.taken }),
        };
        container.addChild(meshes.taken, meshes.blocks);
      } else {
        for (const [mesh, next] of [
          [meshes.blocks, blocks],
          [meshes.taken, taken],
        ] as const) {
          const previous = mesh.geometry;
          mesh.geometry = next;
          previous.destroy();
        }
      }
      // A mesh of no quads is hidden: drawn, it warns of a short vertex buffer and leaves its last quads
      // on screen.
      for (const mesh of [meshes.blocks, meshes.taken]) mesh.visible = mesh.geometry.indices.length > 0;
    },
    setZoom(scale) {
      const next = glyphStep(scale);
      if (next === step) return;
      step = next;
      if (meshes === null) return;
      const held = glyphsOf(step);
      meshes.blocks.texture = held.blocks;
      meshes.taken.texture = held.taken;
    },
    dispose() {
      meshes?.blocks.geometry.destroy(true);
      meshes?.taken.geometry.destroy(true);
      container.destroy({ children: true });
      for (const held of glyphs.values()) {
        held.blocks.destroy(true);
        held.taken.destroy(true);
      }
    },
  };
}
