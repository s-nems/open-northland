import type { TextureSource } from 'pixi.js';
import type { SceneTerrain } from '../../data/scene/index.js';
import {
  appendedNames,
  type BrightnessField,
  type ElevationField,
  type NodeXY,
  nodeLaneUV,
  paintsWater,
  rectTriangleUVs,
  TRANSITION_NONE,
  transitionRef,
  triangleANodes,
  triangleBNodes,
  triangleUVs,
} from '../../data/terrain/index.js';
import { ChunkBatcher, type TerrainBatch, type TerrainLayerKind } from './chunk-batcher.js';
import {
  type BlockMesher,
  DEFAULT_TILE_COLOUR,
  flatTileColour,
  type LaneShading,
  liftFn,
  type NodeLiftFn,
  positions,
} from './geometry.js';
import type { GroundPattern, TerrainTextureSet } from './textures.js';

/**
 * The textured terrain emitters. A decoded map's 1:1 `ground` lanes take the exact path; the per-typeId
 * path is an approximation kept for synthetic grids.
 */

interface ResolvedPattern {
  readonly source: TextureSource;
  readonly pageKey: string;
  readonly pattern: GroundPattern;
  readonly paintsWater: boolean;
}

interface ResolvedTransition {
  readonly pageKey: string;
  readonly source: TextureSource;
  readonly coordsA: readonly (readonly number[])[];
  readonly coordsB: readonly (readonly number[])[];
  readonly paintsWater: boolean;
}

function resolvePattern(textures: TerrainTextureSet, name: string): ResolvedPattern | null {
  const pattern = textures.groundFor?.(name);
  if (pattern === undefined) return null;
  const source = textures.pages.get(pattern.pageKey);
  if (source === undefined) return null;
  return { source, pageKey: pattern.pageKey, pattern, paintsWater: paintsWater(name) };
}

function resolveTransition(textures: TerrainTextureSet, name: string): ResolvedTransition | null {
  const t = textures.transitionFor?.(name);
  if (t === undefined) return null;
  const source = textures.pages.get(t.pageKey);
  if (source === undefined) return null;
  return {
    pageKey: t.pageKey,
    source,
    coordsA: t.coordsA,
    coordsB: t.coordsB,
    paintsWater: paintsWater(name),
  };
}

/** `shadesWater` keeps the water shading off land paint that shares a node with water: a shore
 *  triangle, or a land transition overlaid on a water triangle. */
function pushTriangle(
  batch: TerrainBatch,
  nodes: readonly [NodeXY, NodeXY, NodeXY],
  uvs: readonly number[],
  lift: NodeLiftFn,
  terrain: SceneTerrain,
  lane: LaneShading,
  shadesWater: boolean,
): void {
  const base = batch.positions.length / 2;
  batch.positions.push(...positions(nodes, lift));
  for (const [hx, hy] of nodes) batch.nodes.push(hx, hy);
  batch.uvs.push(...uvs);
  if (lane.brightnessTex !== undefined) {
    for (const [hx, hy] of nodes) {
      batch.brightnessUVs.push(...nodeLaneUV(hx, hy, terrain.width, terrain.height, lane.laneTexWidth));
      batch.waves.push(lane.water.wave(hx, hy));
      // The shore reaches land paint too: the swash washes over the beach beside the water.
      if (shadesWater) batch.water.push(lane.water.surface(hx, hy), lane.water.deep(hx, hy));
      else batch.water.push(0, 0);
      batch.water.push(lane.water.shore(hx, hy));
    }
  }
  batch.indices.push(base, base + 1, base + 2);
}

/** The textured ground's block mesher: one batched mesh per texture page per draw layer plus a fallback
 *  trace for unbound triangles, per block. */
export function texturedMesher(
  terrain: SceneTerrain,
  textures: TerrainTextureSet,
  elevation: ElevationField,
  brightness: BrightnessField,
  lane: LaneShading,
): BlockMesher {
  if (terrain.ground !== undefined && textures.groundFor !== undefined) {
    return groundMesher(terrain, terrain.ground, textures, elevation, brightness, lane);
  }
  const lift = liftFn(terrain, elevation);
  const shaded = lane.brightnessTex !== undefined;
  return (c0, r0, c1, r1) => {
    const batcher = new ChunkBatcher(lane.brightnessTex, lane.waveUniforms, lane.cover);
    for (let row = r0; row <= r1; row++) {
      for (let col = c0; col <= c1; col++) {
        const typeId = terrain.typeIds[row * terrain.width + col] ?? -1;
        const cellTex = textures.cellFor(typeId);
        const source = cellTex !== undefined ? textures.pages.get(cellTex.pageKey) : undefined;
        const triangles = [triangleANodes(col, row), triangleBNodes(col, row)] as const;
        if (cellTex === undefined || source === undefined) {
          for (const nodes of triangles) {
            batcher.drawFallbackTriangle(
              positions(nodes, lift),
              nodes,
              // Unbound typeId → the flat class colour `buildFlat` uses, so a synthetic grid's nav
              // classes still read as grass/water/sand. A textured cell never reaches here.
              cellTex?.fallbackColour ?? flatTileColour(typeId),
              shaded ? brightness.brightnessAt(col, row) : 1,
            );
          }
          continue;
        }
        const batch = batcher.batchFor(cellTex.pageKey, source);
        for (const [t, nodes] of triangles.entries()) {
          pushTriangle(
            batch,
            nodes,
            rectTriangleUVs(cellTex.rect, t === 0 ? 'a' : 'b', source.width, source.height),
            lift,
            terrain,
            lane,
            false, // no pattern names on this path, so nothing here can mark a triangle as water
          );
        }
      }
    }
    return batcher.children();
  };
}

/**
 * The 1:1 per-triangle ground: each cell's two triangles draw the {@link GroundPattern} the decoded map
 * baked into its `empa`/`empb` lanes, plus the `emt1..emt4` transition overlays as translucent RGBA
 * triangles.
 */
function groundMesher(
  terrain: SceneTerrain,
  ground: NonNullable<SceneTerrain['ground']>,
  textures: TerrainTextureSet,
  elevation: ElevationField,
  brightness: BrightnessField,
  lane: LaneShading,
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
      resolved.push(resolvePattern(textures, name));
    for (const name of appendedNames(transitionNames, transitions?.types ?? []))
      resolvedTransitions.push(resolveTransition(textures, name));
  };
  const lift = liftFn(terrain, elevation);
  const shaded = lane.brightnessTex !== undefined;
  return (c0, r0, c1, r1) => {
    resolveAdded();
    const batcher = new ChunkBatcher(lane.brightnessTex, lane.waveUniforms, lane.cover);
    const pushOverlay = (
      laneValue: number,
      nodes: readonly [NodeXY, NodeXY, NodeXY],
      which: 'a' | 'b',
      layer: TerrainLayerKind,
    ): void => {
      const ref = transitionRef(laneValue);
      if (ref === undefined) return;
      const t = resolvedTransitions[ref.transition] ?? null;
      if (t === null) return;
      const coords = (which === 'a' ? t.coordsA : t.coordsB)[ref.pair];
      if (coords === undefined) return;
      pushTriangle(
        batcher.batchFor(t.pageKey, t.source, layer),
        nodes,
        triangleUVs(coords, t.source.width, t.source.height),
        lift,
        terrain,
        lane,
        t.paintsWater,
      );
    };
    for (let row = r0; row <= r1; row++) {
      for (let col = c0; col <= c1; col++) {
        const cell = row * terrain.width + col;
        const nodesA = triangleANodes(col, row);
        const nodesB = triangleBNodes(col, row);
        const a = resolved[ground.a[cell] ?? -1] ?? null;
        const b = resolved[ground.b[cell] ?? -1] ?? null;
        for (const [entry, nodes, which] of [
          [a, nodesA, 'a'],
          [b, nodesB, 'b'],
        ] as const) {
          if (entry === null) {
            const typeId = terrain.typeIds[cell] ?? -1;
            batcher.drawFallbackTriangle(
              positions(nodes, lift),
              nodes,
              textures.cellFor(typeId)?.fallbackColour ?? DEFAULT_TILE_COLOUR,
              shaded ? brightness.brightnessAt(col, row) : 1,
            );
            continue;
          }
          pushTriangle(
            batcher.batchFor(entry.pageKey, entry.source),
            nodes,
            triangleUVs(
              which === 'a' ? entry.pattern.coordsA : entry.pattern.coordsB,
              entry.source.width,
              entry.source.height,
            ),
            lift,
            terrain,
            lane,
            entry.paintsWater,
          );
        }
        if (transitions !== undefined) {
          // Paint order lives in the batcher's layer buckets, so push order here is immaterial.
          pushOverlay(transitions.a1[cell] ?? TRANSITION_NONE, nodesA, 'a', 'overlay1');
          pushOverlay(transitions.b1[cell] ?? TRANSITION_NONE, nodesB, 'b', 'overlay1');
          pushOverlay(transitions.a2[cell] ?? TRANSITION_NONE, nodesA, 'a', 'overlay2');
          pushOverlay(transitions.b2[cell] ?? TRANSITION_NONE, nodesB, 'b', 'overlay2');
        }
      }
    }
    return batcher.children();
  };
}
