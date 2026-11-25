/** The windows and the synthetic map of `npm run bench:editor`; pure, so it unit-tests. */
import { quantile } from './gpu-plan.mjs';

/**
 * Every window the run measures, in order: what the view shows, the view bar's layers switched on, whether
 * the view pans, and the map editor plan's target for its frame intervals. `wide` opens the map at its
 * middle, as the editor does, at the farthest zoom and under a snowfall over the whole map. The `hexes`
 * windows add the hex layers there, at the zoom from which „Zajęte hexy” and the marks draw (`hexes`, the
 * most hexes they draw) and at 100 %; a panning window holds the arrow keys, so the layers draw again
 * as the view leaves what they drew. Each is held to the same target.
 */
const HEX_LAYERS = ['walk', 'occupied', 'owners'];
export const WINDOWS = {
  wide: { zoom: 'farthest', weather: 'snow', layers: [], pan: false, targetP95Ms: 20 },
  wideHexes: { zoom: 'farthest', weather: 'snow', layers: ['walk', 'owners'], pan: false, targetP95Ms: 20 },
  takenHexes: { zoom: 'hexes', weather: 'snow', layers: HEX_LAYERS, pan: false, targetP95Ms: 20 },
  closeHexes: { zoom: 1, weather: 'snow', layers: HEX_LAYERS, pan: false, targetP95Ms: 20 },
  panWideHexes: { zoom: 'farthest', weather: 'snow', layers: ['walk', 'owners'], pan: true, targetP95Ms: 20 },
  panTakenHexes: { zoom: 'hexes', weather: 'snow', layers: HEX_LAYERS, pan: true, targetP95Ms: 20 },
};

/** A panning window holds one arrow key this long, then the other, so the view stays over the map. */
export const PAN_LEG_MS = 1500;
export const PAN_KEYS = ['ArrowRight', 'ArrowLeft'];

/** The map editor plan's large map, in cells. */
const DEFAULT_SIZE = { width: 650, height: 650 };
/** The half-cell lattice is twice the map in each axis. */
const NODES_PER_CELL = 2;

/** `ON_BENCH_EDITOR_SIZE`: `WxH` cells to mirror the map out to, the default 650x650, or `source` for
 *  the map as it ships. */
export function parseMapSize(text) {
  if (text === undefined || text === '') return DEFAULT_SIZE;
  if (text === 'source') return null;
  const match = /^([1-9]\d*)x([1-9]\d*)$/.exec(text);
  if (match === null) throw new Error(`ON_BENCH_EDITOR_SIZE must be WxH or source, not '${text}'`);
  return { width: Number(match[1]), height: Number(match[2]) };
}

/** Reflect `x` into `[0, size)` with period `2 * size`, so a seam joins equal values. */
function reflect(x, size) {
  const m = x % (2 * size);
  return m < size ? m : 2 * size - 1 - m;
}

/** The source index each index of a `width x height` grid mirrored from a `sourceWidth x sourceHeight`
 *  one reads. */
function mirroredIndexes(sourceWidth, sourceHeight, width, height) {
  const out = new Uint32Array(width * height);
  for (let y = 0; y < height; y++) {
    const row = reflect(y, sourceHeight) * sourceWidth;
    for (let x = 0; x < width; x++) out[y * width + x] = row + reflect(x, sourceWidth);
  }
  return out;
}

/** A row-major lane read through `from`, in the lane's own typed array. */
function mirroredLane(lane, from) {
  const out = new lane.constructor(from.length);
  for (let i = 0; i < from.length; i++) out[i] = lane[from[i]];
  return out;
}

/** An ascending index set and its value columns read through `from`: every target index whose source
 *  index the set holds, each with that index's values. */
function mirroredSet(indexes, columns, from) {
  const at = new Map(Array.from(indexes, (index, i) => [index, i]));
  const kept = [];
  const values = columns.map(() => []);
  for (let target = 0; target < from.length; target++) {
    const i = at.get(from[target]);
    if (i === undefined) continue;
    kept.push(target);
    for (const [c, column] of columns.entries()) values[c].push(column[i]);
  }
  return {
    indexes: Uint32Array.from(kept),
    columns: columns.map((column, c) => column.constructor.from(values[c])),
  };
}

/** The node lattice of a `sourceWidth x sourceHeight`-cell map mirrored to `width x height` cells. */
function lattice(sourceWidth, sourceHeight, width, height) {
  return {
    sourceWidth: NODES_PER_CELL * sourceWidth,
    sourceHeight: NODES_PER_CELL * sourceHeight,
    width: NODES_PER_CELL * width,
    height: NODES_PER_CELL * height,
  };
}

/** The `[tile x, tile y]` copies that tile a `width x height` lattice with a `sourceWidth x sourceHeight` one. */
function tiles(sourceWidth, sourceHeight, width, height) {
  const out = [];
  for (let ty = 0; ty * sourceHeight < height; ty++) {
    for (let tx = 0; tx * sourceWidth < width; tx++) out.push([tx, ty]);
  }
  return out;
}

/** Node `(hx, hy)` of the source lattice in tile `(tx, ty)`, mirrored as the lanes are; null past the edge. */
function nodeInTile(hx, hy, [tx, ty], nodes) {
  const x = tx * nodes.sourceWidth + (tx % 2 === 0 ? hx : nodes.sourceWidth - 1 - hx);
  const y = ty * nodes.sourceHeight + (ty % 2 === 0 ? hy : nodes.sourceHeight - 1 - hy);
  return x < nodes.width && y < nodes.height ? { hx: x, hy: y } : null;
}

/**
 * A decoded terrain document (`decodeTerrain`) mirrored out to `width x height` cells: cell `(x, y)` reads
 * source cell `(reflect(x, W), reflect(y, H))`, so the seams join equal values and the lanes keep a real
 * map's runs. The node sets, the landscape objects and the fish mirror at node resolution.
 */
export function mirrorTerrain(source, width, height) {
  const cellsFrom = mirroredIndexes(source.width, source.height, width, height);
  const nodes = lattice(source.width, source.height, width, height);
  const nodesFrom = mirroredIndexes(nodes.sourceWidth, nodes.sourceHeight, nodes.width, nodes.height);
  const cells = (lane) => mirroredLane(lane, cellsFrom);
  const { ground, transitions, objects } = source;
  const shade = mirroredSet(source.shade.cells, [source.shade.values], cellsFrom);
  const roughness = mirroredSet(source.roughness.nodes, [source.roughness.values], nodesFrom);
  const placed = mirroredSet(objects.nodes, [objects.type, objects.level], nodesFrom);
  const owned = mirroredSet(objects.owners.nodes, [objects.owners.seats], nodesFrom);
  return {
    header: source.header,
    width,
    height,
    materials: { names: source.materials.names, cells: cells(source.materials.cells) },
    ground: { patterns: ground.patterns, a: cells(ground.a), b: cells(ground.b) },
    transitions: {
      records: transitions.records,
      a1: cells(transitions.a1),
      b1: cells(transitions.b1),
      a2: cells(transitions.a2),
      b2: cells(transitions.b2),
    },
    elevation: cells(source.elevation),
    ...(source.tints === undefined ? {} : { tints: cells(source.tints) }),
    shade: { cells: shade.indexes, values: shade.columns[0] },
    roughness: { nodes: roughness.indexes, values: roughness.columns[0] },
    roads: { nodes: mirroredSet(source.roads.nodes, [], nodesFrom).indexes },
    objects: {
      types: objects.types,
      nodes: placed.indexes,
      type: placed.columns[0],
      level: placed.columns[1],
      owners: { nodes: owned.indexes, seats: owned.columns[0] },
    },
    fish: tiles(nodes.sourceWidth, nodes.sourceHeight, nodes.width, nodes.height).flatMap((tile) =>
      source.fish.flatMap((swarm) => {
        const at = nodeInTile(swarm.hx, swarm.hy, tile, nodes);
        return at === null ? [] : [{ ...swarm, ...at }];
      }),
    ),
    picks: { transitions: mirroredSet(source.picks.transitions, [], cellsFrom).indexes },
  };
}

/**
 * A map script's authored units copied into every tile of its `source`-sized map mirrored out to
 * `width x height` cells, each link following its own copy.
 */
export function mirrorEntities(entities, source, width, height) {
  const nodes = lattice(source.width, source.height, width, height);
  const out = { buildings: [], humans: [], animals: [], vehicles: [], guides: [], familyLinks: [] };
  for (const tile of tiles(nodes.sourceWidth, nodes.sourceHeight, nodes.width, nodes.height)) {
    const moved = (point) => nodeInTile(point.hx, point.hy, tile, nodes);
    for (const kind of ['buildings', 'animals', 'vehicles', 'guides']) {
      for (const row of entities[kind] ?? []) {
        const at = moved(row);
        if (at !== null) out[kind].push({ ...row, ...at });
      }
    }
    for (const human of entities.humans ?? []) {
      const at = moved(human);
      if (at === null) continue;
      const copy = { ...human, ...at };
      if (human.attach !== undefined) {
        copy.attach = human.attach.flatMap((row) => {
          const to = moved(row);
          return to === null ? [] : [{ ...row, ...to }];
        });
      }
      if (human.boardVehicleAt !== undefined) {
        const to = moved(human.boardVehicleAt);
        if (to === null) delete copy.boardVehicleAt;
        else copy.boardVehicleAt = { ...human.boardVehicleAt, ...to };
      }
      out.humans.push(copy);
    }
    for (const link of entities.familyLinks ?? []) {
      const [first, second] = link.kind === 'marry' ? ['woman', 'man'] : ['child', 'woman'];
      const a = moved(link[first]);
      const b = moved(link[second]);
      if (a !== null && b !== null) out.familyLinks.push({ kind: link.kind, [first]: a, [second]: b });
    }
  }
  return out;
}

/** The p50, p95 and p99 of `intervals` (ms), their maximum and the count over `budgetMs`. */
export function intervalQuantiles(intervals, budgetMs) {
  return {
    frames: intervals.length,
    p50: quantile(intervals, 0.5),
    p95: quantile(intervals, 0.95),
    p99: quantile(intervals, 0.99),
    max: intervals.length === 0 ? null : Math.max(...intervals),
    overBudget: intervals.filter((ms) => ms > budgetMs).length,
  };
}
