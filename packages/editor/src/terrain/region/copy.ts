import { HALF_CELLS_PER_CELL } from '@open-northland/data';
import { transitionRef } from '@open-northland/data/map-format';
import { type CellBox, growBox, PAIR_BY_CORNERS } from '@open-northland/render/data';
import {
  emptyRegionLanes,
  holdsNode,
  IN_SET,
  interiorTriangle,
  type MapScopeModel,
  NO_OBJECT,
  NO_ROUGHNESS_EXCEPTION,
  placeOfCells,
  type Region,
  regionNode,
  shapeOfCells,
  stepsOfNode,
} from '../../model/index.js';
import type { GroundRules } from '../ground-rules.js';
import {
  BARE_LAYER,
  LAYERS_PER_CELL,
  NO_KIND,
  OVERLAY_REACH,
  ruledCorners,
  ruledKind,
  ruledLayers,
  TRIANGLES,
  triangleKinds,
} from '../transition-rule.js';
import { triangleRankA, triangleRankB } from '../triangles.js';

/** The names of one of the map's dictionaries a region uses, each once, in the order it met them. */
function regionNames(of: readonly string[]): { readonly names: string[]; index(at: number): number } {
  const names: string[] = [];
  const indexes = new Map<number, number>();
  return {
    names,
    index(at) {
      let known = indexes.get(at);
      if (known === undefined) {
        known = names.length;
        names.push(of[at] ?? '');
        indexes.set(at, known);
      }
      return known;
    },
  };
}

/**
 * The cells of `box` of the scope as a region, with everything on their nodes: each vertex's ground,
 * height, tint and shade exception; each triangle with every corner in the box, its pattern, overlays,
 * whether it was hand-picked, whether the rules tile it so and what the transition rule lays there; the
 * road, the roughness exceptions, the landscape objects, the shoals and the units on the box's nodes,
 * and the family links between those units. It costs a pass over the box and its nodes, and one over
 * the script's units.
 */
export function copyRegion(scope: MapScopeModel, box: CellBox, rules: GroundRules): Region {
  const { terrain, script } = scope;
  const { width, height, lanes, names } = terrain;
  const shape = shapeOfCells(box);
  const place = placeOfCells(box);
  const materials = regionNames(names.materials);
  const patterns = regionNames(names.patterns);
  const transitions = regionNames(names.transitions);
  const objectKinds = regionNames(names.objects);
  const region = emptyRegionLanes(shape);
  const ranks = names.materials.map((name) => rules.rankOf(name));
  const kinds = names.patterns.map((name) => rules.transitions.kindOf(name));
  const kindOf = (pattern: number): number => kinds[pattern] ?? NO_KIND;
  const ruled = ruledLayers(
    width,
    height,
    triangleKinds(
      width,
      growBox(box, OVERLAY_REACH, width, height),
      (cell) => kindOf(lanes.groundA[cell] ?? 0),
      (cell) => kindOf(lanes.groundB[cell] ?? 0),
    ),
    box,
    rules.transitions.drawn,
  );
  const triangleLanes = {
    a: { pattern: lanes.groundA, overlays: [lanes.transitionsA1, lanes.transitionsA2], rank: triangleRankA },
    b: { pattern: lanes.groundB, overlays: [lanes.transitionsB1, lanes.transitionsB2], rank: triangleRankB },
  } as const;

  for (let row = 0; row < shape.rows; row++) {
    for (let column = 0; column < shape.columns; column++) {
      const at = row * shape.columns + column;
      const [mapColumn, mapRow] = [box.minCol + column, box.minRow + row];
      const cell = mapRow * width + mapColumn;
      region.vertices.materials[at] = materials.index(lanes.materials[cell] ?? 0);
      region.vertices.elevation[at] = lanes.elevation[cell] ?? 0;
      region.vertices.tints[at] = lanes.tints[cell] ?? 0;
      region.vertices.shade[at] = lanes.shade[cell] ?? 0;
      for (const [slot, triangle] of (['a', 'b'] as const).entries()) {
        if (!interiorTriangle(shape, row, column, triangle)) continue;
        const from = triangleLanes[triangle];
        const into = region[triangle];
        const pattern = from.pattern[cell] ?? 0;
        const rank = from.rank(lanes.materials, ranks, width, height, mapColumn, mapRow);
        into.pattern[at] = patterns.index(pattern);
        into.tiled[at] = Number(rules.patternAt(rank, mapColumn, mapRow) === names.patterns[pattern]);
        into.picked[at] = Number(lanes.picks[cell] === IN_SET);
        for (const [layer, overlays] of from.overlays.entries()) {
          const lane = into.layers[layer];
          if (lane === undefined) continue;
          const overlay = transitionRef(overlays[cell] ?? 0);
          if (overlay !== undefined) {
            lane.record[at] = transitions.index(overlay.record) + 1;
            lane.corners[at] = PAIR_BY_CORNERS[triangle].indexOf(overlay.pair);
          }
          const answer = ruled[at * LAYERS_PER_CELL + slot + layer * TRIANGLES] ?? BARE_LAYER;
          if (answer === BARE_LAYER) continue;
          lane.ruledKind[at] = ruledKind(answer);
          lane.ruledCorners[at] = ruledCorners(answer);
        }
      }
    }
  }

  // The box's nodes: its vertices' rows and the half rows between them, a node past its edge columns.
  const nodeWidth = width * HALF_CELLS_PER_CELL;
  const roads: number[] = [];
  const roughness = { at: [] as number[], values: [] as number[] };
  const objects = { at: [] as number[], type: [] as number[], level: [] as number[], owner: [] as number[] };
  const inRegion = (hx: number, hy: number): boolean => holdsNode(shape, ...stepsOfNode(place, hx, hy));
  for (let hy = HALF_CELLS_PER_CELL * box.minRow; hy <= HALF_CELLS_PER_CELL * box.maxRow; hy++) {
    const firstHx = Math.max(0, HALF_CELLS_PER_CELL * box.minCol - 1);
    const lastHx = Math.min(nodeWidth - 1, HALF_CELLS_PER_CELL * box.maxCol + HALF_CELLS_PER_CELL);
    for (let hx = firstHx; hx <= lastHx; hx++) {
      if (!inRegion(hx, hy)) continue;
      const node = hy * nodeWidth + hx;
      const at = regionNode(shape, ...stepsOfNode(place, hx, hy));
      if (lanes.roads[node] === IN_SET) roads.push(at);
      const rough = lanes.roughness[node] ?? NO_ROUGHNESS_EXCEPTION;
      if (rough !== NO_ROUGHNESS_EXCEPTION) {
        roughness.at.push(at);
        roughness.values.push(rough);
      }
      const type = lanes.objectType[node] ?? NO_OBJECT;
      if (type === NO_OBJECT) continue;
      objects.at.push(at);
      objects.type.push(objectKinds.index(type));
      objects.level.push(lanes.objectLevel[node] ?? 0);
      objects.owner.push(lanes.objectOwner[node] ?? 0);
    }
  }
  const fish = terrain.fish.flatMap((shoal) =>
    inRegion(shoal.hx, shoal.hy)
      ? [{ at: regionNode(shape, ...stepsOfNode(place, shoal.hx, shoal.hy)), count: shoal.count }]
      : [],
  );
  const units = script.units.flatMap((unit) =>
    inRegion(unit.hx, unit.hy)
      ? [{ at: regionNode(shape, ...stepsOfNode(place, unit.hx, unit.hy)), unit }]
      : [],
  );
  const held = new Set<string>(units.map(({ unit }) => unit.id));
  const ends = (link: Region['families'][number]): readonly string[] =>
    link.kind === 'marry' ? [link.woman, link.man] : [link.child, link.woman];
  const touching = script.families.filter((link) => ends(link).some((id) => held.has(id)));
  const families = touching.filter((link) => ends(link).every((id) => held.has(id)));
  return {
    ...shape,
    names: {
      materials: materials.names,
      patterns: patterns.names,
      transitions: transitions.names,
      objects: objectKinds.names,
    },
    ...region,
    nodes: {
      roads: Uint32Array.from(roads),
      roughness: { at: Uint32Array.from(roughness.at), values: Uint8Array.from(roughness.values) },
      objects: {
        at: Uint32Array.from(objects.at),
        type: Uint32Array.from(objects.type),
        level: Uint8Array.from(objects.level),
        owner: Uint8Array.from(objects.owner),
      },
    },
    fish,
    units,
    families,
    outsideFamilies: touching.length - families.length,
  };
}
