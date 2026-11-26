import { type ElevationField, halfCellToScreenX, halfCellToScreenY, WashMesh } from '@open-northland/render';
import { cellNode, nodeLift } from '@open-northland/render/data';
import type { NodeFactsAnswer } from '@open-northland/sim';
import { BufferImageSource, Container, Mesh, Texture } from 'pixi.js';
import { HEX_WASH } from './catalogue.js';
import { type CellGrid, cellsOfNodes, latticeGeometry } from './cells.js';
import { hexStateOf } from './hexes.js';
import { lineQuad } from './lines.js';
import { NODE_STEP_X, type NodeRange } from './range.js';

const RGBA = 4;
const GREEN = 1;
const BLUE = 2;
const ALPHA = 3;
const BYTE = 0xff;
const RED_SHIFT = 16;
const GREEN_SHIFT = 8;
/** A clear texel round the wash's texture, which the lattice's vertices past the range clamp to. */
const PAD = 1;
const TEXEL_CENTRE = 0.5;
/** The marks (UI.md "View layers"), in world px about a hex's centre: a dark slash on walking only, a
 *  white cross on no way through, each arm reaching this share of half a hex's width, its rise this
 *  share of its run. Editor design values. */
const MARK_INK = 0x14110c;
const MARK_LIGHT = 0xffffff;
const MARK_REACH = 0.4;
const MARK_RISE = 0.6;
const MARK_HALF_WIDTH = 1.2;

/**
 * Node `(hx, hy)` on the lattice turned an eighth: its diamond is the unit square about `(a, b)`, so a
 * texture of one texel a node, sampled nearest, draws every hex's diamond whole.
 */
function turnedA(hx: number, hy: number): number {
  return hx + ((hy + 1) >> 1);
}
function turnedB(hx: number, hy: number): number {
  return hx - (hy >> 1);
}

/** The texel box of `range` turned an eighth, a clear texel round it. */
export interface TurnedBox {
  readonly a0: number;
  readonly b0: number;
  readonly width: number;
  readonly height: number;
}

export function turnedBox(range: NodeRange): TurnedBox {
  const a0 = turnedA(range.x0, range.y0) - PAD;
  const b0 = turnedB(range.x0, range.y1) - PAD;
  return {
    a0,
    b0,
    width: turnedA(range.x1, range.y1) + PAD - a0 + 1,
    height: turnedB(range.x1, range.y0) + PAD - b0 + 1,
  };
}

/** Where node `(hx, hy)` samples the wash texture of `box`, its texel's centre, written into `uvs` at
 *  `at` and `at + 1`. */
export function writeTurnedUv(hx: number, hy: number, box: TurnedBox, uvs: Float32Array, at: number): void {
  uvs[at] = (turnedA(hx, hy) - box.a0 + TEXEL_CENTRE) / box.width;
  uvs[at + 1] = (turnedB(hx, hy) - box.b0 + TEXEL_CENTRE) / box.height;
}

/** One texel a node of `range`, RGBA row by row over `box`: its land state's wash, clear on water and
 *  past the range. */
export function washTexels(range: NodeRange, box: TurnedBox, hexes: NodeFactsAnswer): Uint8Array {
  const pixels = new Uint8Array(box.width * box.height * RGBA);
  for (let hy = range.y0; hy <= range.y1; hy++) {
    for (let hx = range.x0; hx <= range.x1; hx++) {
      const state = hexStateOf(hexes.facts[hy * hexes.width + hx] ?? 0);
      if (state === 'water') continue;
      const { colour, alpha } = HEX_WASH[state];
      const at = ((turnedB(hx, hy) - box.b0) * box.width + turnedA(hx, hy) - box.a0) * RGBA;
      pixels[at] = (colour >> RED_SHIFT) & BYTE;
      pixels[at + GREEN] = (colour >> GREEN_SHIFT) & BYTE;
      pixels[at + BLUE] = colour & BYTE;
      pixels[at + ALPHA] = Math.round(alpha * BYTE);
    }
  }
  return pixels;
}

function washTexture(range: NodeRange, box: TurnedBox, hexes: NodeFactsAnswer): Texture {
  return new Texture({
    source: new BufferImageSource({
      resource: washTexels(range, box, hexes),
      width: box.width,
      height: box.height,
      scaleMode: 'nearest',
    }),
  });
}

/**
 * „Chodzenie i budowa” (UI.md "View layers"): every hex washed by what the world lets it do, read from
 * its node facts. The wash is a texture of one texel a node on the ground's lattice, so it follows the
 * relief and costs the lattice of the range, never a shape per hex; the marks inside the hexes are line
 * quads of the range.
 */
export interface WalkLayer {
  readonly wash: Container;
  readonly marks: Container;
  drawWash(range: NodeRange): void;
  drawMarks(range: NodeRange): void;
  dispose(): void;
}

export function createWalkLayer(
  cells: CellGrid,
  elevation: ElevationField,
  hexesNow: () => NodeFactsAnswer,
): WalkLayer {
  const wash = new Container();
  let mesh: Mesh | null = null;
  const slashes = new WashMesh();
  const crosses = new WashMesh();
  slashes.host.tint = MARK_INK;
  crosses.host.tint = MARK_LIGHT;
  const marks = new Container();
  marks.addChild(slashes.host, crosses.host);
  const reach = (NODE_STEP_X / 2) * MARK_REACH;
  const rise = reach * MARK_RISE;
  return {
    wash,
    marks,
    drawWash(range) {
      const box = turnedBox(range);
      const texture = washTexture(range, box, hexesNow());
      const geometry = latticeGeometry(cellsOfNodes(range, cells), cells, elevation, (col, row, uvs, at) => {
        const [hx, hy] = cellNode(col, row);
        writeTurnedUv(hx, hy, box, uvs, at);
      });
      if (mesh === null) {
        mesh = new Mesh({ geometry, texture });
        wash.addChild(mesh);
        return;
      }
      const previous = { geometry: mesh.geometry, texture: mesh.texture };
      mesh.geometry = geometry;
      mesh.texture = texture;
      previous.geometry.destroy();
      previous.texture.destroy(true);
    },
    drawMarks(range) {
      const hexes = hexesNow();
      slashes.shape.clear();
      crosses.shape.clear();
      for (let hy = range.y0; hy <= range.y1; hy++) {
        for (let hx = range.x0; hx <= range.x1; hx++) {
          const state = hexStateOf(hexes.facts[hy * hexes.width + hx] ?? 0);
          if (state !== 'walk' && state !== 'blocked') continue;
          const x = halfCellToScreenX(hx, hy);
          const y = halfCellToScreenY(hy) - nodeLift(cells.liftAt, hx, hy, cells.width, cells.height);
          const target = state === 'walk' ? slashes : crosses;
          lineQuad(target, x - reach, y + rise, x + reach, y - rise, MARK_HALF_WIDTH);
          if (state === 'blocked')
            lineQuad(target, x - reach, y - rise, x + reach, y + rise, MARK_HALF_WIDTH);
        }
      }
      slashes.commit();
      crosses.commit();
    },
    dispose() {
      if (mesh !== null) {
        mesh.geometry.destroy();
        mesh.texture.destroy(true);
      }
      slashes.destroy();
      crosses.destroy();
      wash.destroy({ children: true });
      marks.destroy({ children: true });
    },
  };
}
