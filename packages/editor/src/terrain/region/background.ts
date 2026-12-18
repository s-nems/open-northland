import {
  COLUMN_STEP,
  edgeEnds,
  type Region,
  type RegionShape,
  ROW_STEP,
  regionSteps,
  regionVertex,
  vertexIndexAt,
} from '../../model/index.js';

/** What of a region is only the ground it was cut out of, which a paste „Bez tła” leaves out. */
export interface RegionBackground {
  /** Per vertex, 1 where it is background. */
  readonly vertices: Uint8Array;
  /** The height the background stands at: the mean of its vertices, rounded. */
  readonly level: number;
}

const BACKGROUND = 1;
/** The steps from a vertex to each vertex it shares an edge with. */
const NEIGHBOURS: readonly (readonly [number, number])[] = [
  [-COLUMN_STEP, 0],
  [COLUMN_STEP, 0],
  [-ROW_STEP, -ROW_STEP],
  [ROW_STEP, -ROW_STEP],
  [-ROW_STEP, ROW_STEP],
  [ROW_STEP, ROW_STEP],
];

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
  for (const at of open) vertices[at] = BACKGROUND;
  let reached = 0;
  let heights = 0;
  for (let at = open.pop(); at !== undefined; at = open.pop()) {
    reached++;
    heights += elevation[at] ?? 0;
    const [u, v] = regionVertex(region, Math.floor(at / columns), at % columns);
    for (const [du, dv] of NEIGHBOURS) {
      const next = vertexIndexAt(region, u + du, v + dv);
      if (next < 0 || vertices[next] === BACKGROUND || materials[next] !== ground) continue;
      vertices[next] = BACKGROUND;
      open.push(next);
    }
  }
  if (reached === 0 || reached === vertices.length) return null;
  return { vertices, level: Math.round(heights / reached) };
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
  if (vertex >= 0) return background.vertices[vertex] === BACKGROUND;
  const ends = edgeEnds(shape, u, v);
  return (
    ends !== null &&
    background.vertices[ends[0]] === BACKGROUND &&
    background.vertices[ends[1]] === BACKGROUND
  );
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
