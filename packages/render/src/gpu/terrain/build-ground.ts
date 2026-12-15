import { NO_OVERLAY, transitionRef } from '@open-northland/map-format';
import type { SceneTerrain } from '../../data/scene/index.js';
import {
  appendedNames,
  type BrightnessField,
  type CellTexture,
  type ElevationField,
  paintsWater,
  rectTriangleUVs,
  triangleUVs,
} from '../../data/terrain/index.js';
import type { BlockWriter, GroundPage, TerrainLayerKind } from './block-writer.js';
import { CellTriangles } from './cell-triangles.js';
import {
  type BlockMesher,
  DEFAULT_TILE_COLOUR,
  flatTileColour,
  type LaneShading,
  liftFn,
} from './geometry.js';
import type { TerrainTextureSet } from './textures.js';
import { type TriangleUVs, triangleUVsOf } from './uv-table.js';

/**
 * The textured terrain emitters. A map's 1:1 `ground` lanes take the exact path; the per-typeId path
 * is an approximation kept for synthetic grids.
 */

/** A ground pattern's page and the page UVs of its two triangles. */
interface ResolvedPattern {
  readonly page: GroundPage;
  readonly uvsA: TriangleUVs;
  readonly uvsB: TriangleUVs;
  readonly paintsWater: boolean;
}

/** A transition's page and, per pair variant, the page UVs of each triangle. */
interface ResolvedTransition {
  readonly page: GroundPage;
  readonly uvsA: readonly TriangleUVs[];
  readonly uvsB: readonly TriangleUVs[];
  readonly paintsWater: boolean;
}

function resolvePattern(
  textures: TerrainTextureSet,
  writer: BlockWriter,
  name: string,
): ResolvedPattern | null {
  const pattern = textures.groundFor?.(name);
  if (pattern === undefined) return null;
  const source = textures.pages.get(pattern.pageKey);
  if (source === undefined) return null;
  return {
    page: writer.page(pattern.pageKey, source),
    uvsA: triangleUVsOf(triangleUVs(pattern.coordsA, source.width, source.height)),
    uvsB: triangleUVsOf(triangleUVs(pattern.coordsB, source.width, source.height)),
    paintsWater: paintsWater(name),
  };
}

function resolveTransition(
  textures: TerrainTextureSet,
  writer: BlockWriter,
  name: string,
): ResolvedTransition | null {
  const t = textures.transitionFor?.(name);
  if (t === undefined) return null;
  const source = textures.pages.get(t.pageKey);
  if (source === undefined) return null;
  return {
    page: writer.page(t.pageKey, source),
    uvsA: t.coordsA.map((coords) => triangleUVsOf(triangleUVs(coords, source.width, source.height))),
    uvsB: t.coordsB.map((coords) => triangleUVsOf(triangleUVs(coords, source.width, source.height))),
    paintsWater: paintsWater(name),
  };
}

/** The textured ground's block mesher, made once per map; a triangle without a page draws flat. */
export function texturedMesher(
  terrain: SceneTerrain,
  textures: TerrainTextureSet,
  elevation: ElevationField,
  brightness: BrightnessField,
  lane: LaneShading,
  writer: BlockWriter,
): BlockMesher {
  const cells = new CellTriangles(liftFn(terrain, elevation), lane, writer);
  if (terrain.ground !== undefined && textures.groundFor !== undefined) {
    return groundMesher(terrain, terrain.ground, textures, brightness, lane, writer, cells);
  }
  const shaded = lane.brightnessTex !== undefined;
  // Each binding's two triangles' UVs, made once.
  const rectUVs = new WeakMap<CellTexture, { readonly a: TriangleUVs; readonly b: TriangleUVs }>();
  return (c0, r0, c1, r1) => {
    cells.begin(c0, r0, c1, r1);
    for (let row = r0; row <= r1; row++) {
      for (let col = c0; col <= c1; col++) {
        const typeId = terrain.typeIds?.[row * terrain.width + col] ?? -1;
        const cellTex = textures.cellFor(typeId);
        const source = cellTex !== undefined ? textures.pages.get(cellTex.pageKey) : undefined;
        if (cellTex === undefined || source === undefined) {
          // Unbound typeId → the flat class colour `buildFlat` uses, so a synthetic grid's nav classes
          // still read as grass/water/sand. A textured cell never reaches here.
          const colour = cellTex?.fallbackColour ?? flatTileColour(typeId);
          const shade = shaded ? brightness.brightnessAt(col, row) : 1;
          cells.flat(colour, shade, col, row, 'a');
          cells.flat(colour, shade, col, row, 'b');
          continue;
        }
        const page = writer.page(cellTex.pageKey, source);
        let uvs = rectUVs.get(cellTex);
        if (uvs === undefined) {
          const of = (which: 'a' | 'b'): TriangleUVs =>
            triangleUVsOf(rectTriangleUVs(cellTex.rect, which, source.width, source.height));
          uvs = { a: of('a'), b: of('b') };
          rectUVs.set(cellTex, uvs);
        }
        // No pattern names on this path, so nothing here can mark a triangle as water.
        cells.textured('base', page, col, row, 'a', uvs.a, false);
        cells.textured('base', page, col, row, 'b', uvs.b, false);
      }
    }
    return writer.meshes();
  };
}

/**
 * The 1:1 per-triangle ground: each cell's two triangles draw the ground pattern the map's ground lanes
 * name, plus its transition overlays as translucent RGBA triangles.
 */
function groundMesher(
  terrain: SceneTerrain,
  ground: NonNullable<SceneTerrain['ground']>,
  textures: TerrainTextureSet,
  brightness: BrightnessField,
  lane: LaneShading,
  writer: BlockWriter,
  cells: CellTriangles,
): BlockMesher {
  // Each dictionary name resolves once (index-aligned); a name the IR lacks, or a page that failed to
  // load, resolves null, and its triangle falls back or its overlay is skipped.
  const resolved: (ResolvedPattern | null)[] = [];
  const resolvedTransitions: (ResolvedTransition | null)[] = [];
  const patternNames: string[] = [];
  const transitionNames: string[] = [];
  const transitions = terrain.transitions;
  // An edited map's dictionaries may grow at their end between two blocks.
  const resolveAdded = (): void => {
    for (const name of appendedNames(patternNames, ground.patterns))
      resolved.push(resolvePattern(textures, writer, name));
    for (const name of appendedNames(transitionNames, transitions?.types ?? []))
      resolvedTransitions.push(resolveTransition(textures, writer, name));
  };
  const shaded = lane.brightnessTex !== undefined;
  const overlay = (
    laneValue: number,
    col: number,
    row: number,
    which: 'a' | 'b',
    layer: TerrainLayerKind,
  ): void => {
    const ref = transitionRef(laneValue);
    if (ref === undefined) return;
    const t = resolvedTransitions[ref.record] ?? null;
    if (t === null) return;
    const uvs = (which === 'a' ? t.uvsA : t.uvsB)[ref.pair];
    if (uvs === undefined) return;
    cells.textured(layer, t.page, col, row, which, uvs, t.paintsWater);
  };
  const base = (entry: ResolvedPattern | null, col: number, row: number, which: 'a' | 'b'): void => {
    if (entry === null) {
      cells.flat(DEFAULT_TILE_COLOUR, shaded ? brightness.brightnessAt(col, row) : 1, col, row, which);
      return;
    }
    const uvs = which === 'a' ? entry.uvsA : entry.uvsB;
    cells.textured('base', entry.page, col, row, which, uvs, entry.paintsWater);
  };
  return (c0, r0, c1, r1) => {
    cells.begin(c0, r0, c1, r1);
    resolveAdded();
    for (let row = r0; row <= r1; row++) {
      for (let col = c0; col <= c1; col++) {
        const cell = row * terrain.width + col;
        base(resolved[ground.a[cell] ?? -1] ?? null, col, row, 'a');
        base(resolved[ground.b[cell] ?? -1] ?? null, col, row, 'b');
        if (transitions !== undefined) {
          // Each layer paints over the one below whatever the order here, which orders the triangles
          // and pages within a layer.
          overlay(transitions.a1[cell] ?? NO_OVERLAY, col, row, 'a', 'overlay1');
          overlay(transitions.b1[cell] ?? NO_OVERLAY, col, row, 'b', 'overlay1');
          overlay(transitions.a2[cell] ?? NO_OVERLAY, col, row, 'a', 'overlay2');
          overlay(transitions.b2[cell] ?? NO_OVERLAY, col, row, 'b', 'overlay2');
        }
      }
    }
    return writer.meshes();
  };
}
