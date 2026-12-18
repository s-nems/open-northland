import {
  type EditorTerrain,
  edgeEnds,
  IN_SET,
  placedCell,
  type Region,
  type RegionPlace,
  type RegionShape,
  regionSteps,
  regionVertex,
  VERTEX_NEIGHBOURS,
  vertexIndexAt,
} from '../../model/index.js';

/** What of a region is only the ground it was cut out of, which a paste „Bez tła” leaves out. */
export interface RegionBackground {
  /** Per vertex, `IN_SET` where it is background. */
  readonly vertices: Uint8Array;
  /** The background vertices a lift is read at, spread evenly over all of them, and the mean of their
   *  heights in the region, rounded: the height the background stands at. */
  readonly samples: Uint32Array;
  readonly level: number;
}

/** The most background vertices whose heights say how high the map stands under a background: enough
 *  for a steady mean, few enough to read at every place the pointer shows a paste. An editor design
 *  value. */
const MOST_LIFT_SAMPLES = 1024;

/**
 * The background of `region`: the vertices of the material most of its border holds that are joined to
 * the border through vertices of that material, so a pond inside an island stays the island's. Null
 * where that leaves nothing to paste, a region of one ground from edge to edge. It costs a pass over
 * the vertices.
 */
export function regionBackground(region: Region): RegionBackground | null {
  const { columns, rows } = region;
  const { materials, elevation } = region.vertices;
  const border: number[] = [];
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      if (row === 0 || row === rows - 1 || column === 0 || column === columns - 1)
        border.push(row * columns + column);
    }
  }
  const counts = new Map<number, number>();
  for (const at of border) counts.set(materials[at] ?? 0, (counts.get(materials[at] ?? 0) ?? 0) + 1);
  const [ground] = [...counts].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0] ?? [0];
  const vertices = new Uint8Array(columns * rows);
  const open = border.filter((at) => materials[at] === ground);
  for (const at of open) vertices[at] = IN_SET;
  const reached: number[] = [];
  for (let at = open.pop(); at !== undefined; at = open.pop()) {
    reached.push(at);
    const [u, v] = regionVertex(region, Math.floor(at / columns), at % columns);
    for (const [du, dv] of VERTEX_NEIGHBOURS) {
      const next = vertexIndexAt(region, u + du, v + dv);
      if (next < 0 || vertices[next] === IN_SET || materials[next] !== ground) continue;
      vertices[next] = IN_SET;
      open.push(next);
    }
  }
  if (reached.length === 0 || reached.length === vertices.length) return null;
  const stride = Math.ceil(reached.length / MOST_LIFT_SAMPLES);
  const samples = Uint32Array.from(reached.filter((_, index) => index % stride === 0));
  const heights = samples.reduce((sum, at) => sum + (elevation[at] ?? 0), 0);
  return { vertices, samples, level: Math.round(heights / samples.length) };
}

/** How far the map stands above the background of a region of `shape` at `place`, a place it fits: the
 *  mean height of the cells under the background's samples, less the background's own. A paste
 *  „Bez tła” lifts what it writes by it. */
export function backgroundLift(
  terrain: EditorTerrain,
  shape: RegionShape,
  place: RegionPlace,
  background: RegionBackground,
): number {
  let heights = 0;
  for (const at of background.samples) {
    const cell = placedCell(shape, place, Math.floor(at / shape.columns), at % shape.columns);
    heights += terrain.lanes.elevation[cell.row * terrain.width + cell.column] ?? 0;
  }
  return Math.round(heights / background.samples.length) - background.level;
}

/** Whether the node at steps `(u, v)` of a region of `shape` is background: a background vertex, or the
 *  middle of an edge between two. */
export function inBackground(
  shape: RegionShape,
  background: RegionBackground,
  u: number,
  v: number,
): boolean {
  const vertex = vertexIndexAt(shape, u, v);
  if (vertex >= 0) return background.vertices[vertex] === IN_SET;
  const ends = edgeEnds(shape, u, v);
  return ends !== null && background.vertices[ends[0]] === IN_SET && background.vertices[ends[1]] === IN_SET;
}

/** `region` without what stands on its background: its landscape objects, shoals and units there, and
 *  the family links to those units, which count as links to units outside it. Its ground stays whole. */
export function withoutBackground(region: Region, background: RegionBackground): Region {
  const kept = (at: number): boolean => !inBackground(region, background, ...regionSteps(region, at));
  const { objects } = region.nodes;
  const stays = Array.from(objects.at, kept);
  const filtered = <Lane extends Uint8Array | Uint32Array>(lane: Lane): Lane =>
    lane.filter((_, index) => stays[index] === true) as Lane;
  const units = region.units.filter(({ at }) => kept(at));
  const held = new Set<string>(units.map(({ unit }) => unit.id));
  const families = region.families.filter((link) =>
    link.kind === 'couple'
      ? held.has(link.woman) && held.has(link.man)
      : held.has(link.child) && held.has(link.mother),
  );
  return {
    ...region,
    nodes: {
      ...region.nodes,
      objects: {
        at: filtered(objects.at),
        type: filtered(objects.type),
        level: filtered(objects.level),
        owner: filtered(objects.owner),
        chest: filtered(objects.chest),
        tint: filtered(objects.tint),
        infinite: filtered(objects.infinite),
      },
    },
    fish: region.fish.filter(({ at }) => kept(at)),
    units,
    families,
    outsideFamilies: region.outsideFamilies + region.families.length - families.length,
  };
}
