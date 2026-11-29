import type { NodeBox } from '@open-northland/data';
import { NO_ROUGHNESS_EXCEPTION } from '@open-northland/editor/model';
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
/** The marks, in world px about a hex's centre: a dark slash on walking only, a
 *  white cross on no way through, each arm reaching this share of half a hex's width, its rise this
 *  share of its run. Editor design values. */
const MARK_INK = 0x14110c;
const MARK_LIGHT = 0xffffff;
const MARK_REACH = 0.4;
const MARK_RISE = 0.6;
const MARK_HALF_WIDTH = 1.2;
/** The ring round a hex whose roughness the map sets apart from its ground's: a light line on a wider
 *  dark one, its radius this share of half a hex's width and squashed as the hex is, drawn in this many
 *  segments. Editor design values. */
const RING_REACH = 0.62;
const RING_SQUASH = 0.6;
const RING_SEGMENTS = 12;
const RING_INK_HALF_WIDTH = 1.6;
const RING_LIGHT_HALF_WIDTH = 0.8;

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
 * „Chodzenie i budowa”: every hex washed by what the world lets it do, read from
 * its node facts, and a ring round each hex whose roughness the map's lane `roughness` sets apart from
 * the rule's. The wash is a texture of one texel a node on the ground's lattice, so it follows the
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
  roughness: Uint8Array,
): WalkLayer {
  const wash = new Container();
  let mesh: Mesh | null = null;
  const slashes = new WashMesh();
  const crosses = new WashMesh();
  const ringInk = new WashMesh();
  const rings = new WashMesh();
  slashes.host.tint = MARK_INK;
  crosses.host.tint = MARK_LIGHT;
  ringInk.host.tint = MARK_INK;
  rings.host.tint = MARK_LIGHT;
  const marks = new Container();
  marks.addChild(slashes.host, crosses.host, ringInk.host, rings.host);
  const reach = (NODE_STEP_X / 2) * MARK_REACH;
  const rise = reach * MARK_RISE;
  const ringX = (NODE_STEP_X / 2) * RING_REACH;
  const ringY = ringX * RING_SQUASH;
  const ring = (x: number, y: number): void => {
    for (let at = 0; at < RING_SEGMENTS; at++) {
      const from = (at / RING_SEGMENTS) * 2 * Math.PI;
      const to = ((at + 1) / RING_SEGMENTS) * 2 * Math.PI;
      const [x0, y0] = [x + ringX * Math.cos(from), y + ringY * Math.sin(from)];
      const [x1, y1] = [x + ringX * Math.cos(to), y + ringY * Math.sin(to)];
      lineQuad(ringInk, x0, y0, x1, y1, RING_INK_HALF_WIDTH);
      lineQuad(rings, x0, y0, x1, y1, RING_LIGHT_HALF_WIDTH);
    }
  };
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
      ringInk.shape.clear();
      rings.shape.clear();
      for (let hy = range.y0; hy <= range.y1; hy++) {
        for (let hx = range.x0; hx <= range.x1; hx++) {
          const node = hy * hexes.width + hx;
          const state = hexStateOf(hexes.facts[node] ?? 0);
          const ringed = (roughness[node] ?? NO_ROUGHNESS_EXCEPTION) !== NO_ROUGHNESS_EXCEPTION;
          if (state !== 'walk' && state !== 'blocked' && !ringed) continue;
          const x = halfCellToScreenX(hx, hy);
          const y = halfCellToScreenY(hy) - nodeLift(cells.liftAt, hx, hy, cells.width, cells.height);
          if (ringed) ring(x, y);
          if (state !== 'walk' && state !== 'blocked') continue;
          const target = state === 'walk' ? slashes : crosses;
          lineQuad(target, x - reach, y + rise, x + reach, y - rise, MARK_HALF_WIDTH);
          if (state === 'blocked')
            lineQuad(target, x - reach, y - rise, x + reach, y + rise, MARK_HALF_WIDTH);
        }
      }
      slashes.commit();
      crosses.commit();
      ringInk.commit();
      rings.commit();
    },
    dispose() {
      if (mesh !== null) {
        mesh.geometry.destroy();
        mesh.texture.destroy(true);
      }
      slashes.destroy();
      crosses.destroy();
      ringInk.destroy();
      rings.destroy();
      wash.destroy({ children: true });
      marks.destroy({ children: true });
    },
  };
}

/** How many hexes of the map hold a roughness exception, kept up per change of the lane. */
export interface RingedCount {
  /** The lane changed inside `box`: the count follows the nodes there. */
  changed(box: NodeBox): void;
  /** Whether any hex of the map holds one. */
  any(): boolean;
}

/** The count of `roughness`'s exceptions on a lattice `nodeWidth` nodes wide, read whole once and then
 *  only where a change says. */
export function countRingedHexes(roughness: Uint8Array, nodeWidth: number): RingedCount {
  const ringed = (node: number): boolean =>
    (roughness[node] ?? NO_ROUGHNESS_EXCEPTION) !== NO_ROUGHNESS_EXCEPTION;
  const marked = new Uint8Array(roughness.length);
  let count = 0;
  for (let node = 0; node < marked.length; node++) {
    if (!ringed(node)) continue;
    marked[node] = 1;
    count++;
  }
  return {
    changed({ minHx, maxHx, minHy, maxHy }) {
      for (let hy = minHy; hy <= maxHy; hy++) {
        for (let node = hy * nodeWidth + minHx; node <= hy * nodeWidth + maxHx; node++) {
          const now = ringed(node) ? 1 : 0;
          if (now === marked[node]) continue;
          marked[node] = now;
          count += now === 1 ? 1 : -1;
        }
      }
    },
    any: () => count > 0,
  };
}
