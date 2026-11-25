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
/** A placements lane is a flat run of `[hx, hy, typeIndex]` triples. */
const PLACEMENT_STRIDE = 3;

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

/** A row-major lane `sourceWidth` wide, mirrored out to `width x height`. */
function mirroredLane(lane, sourceWidth, sourceHeight, width, height) {
  if (lane === undefined) return undefined;
  const out = new Array(width * height);
  for (let y = 0; y < height; y++) {
    const row = reflect(y, sourceHeight) * sourceWidth;
    for (let x = 0; x < width; x++) out[y * width + x] = lane[row + reflect(x, sourceWidth)];
  }
  return out;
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

/** The authored units copied into every tile, each link following its own copy. */
function tiledEntities(entities, nodes) {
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

/**
 * A decoded map mirrored out to `width x height` cells: cell `(x, y)` reads source cell
 * `(reflect(x, W), reflect(y, H))`, so the seams join equal values and the lanes keep a real map's runs.
 * The node lanes, the landscape objects and the fish mirror at node resolution; every authored unit is
 * copied into each mirrored tile, so the units grow with the area as the objects do.
 */
export function mirrorMap(source, width, height) {
  const sw = source.width;
  const sh = source.height;
  const nodes = {
    sourceWidth: NODES_PER_CELL * sw,
    sourceHeight: NODES_PER_CELL * sh,
    width: NODES_PER_CELL * width,
    height: NODES_PER_CELL * height,
  };
  const cells = (lane) => mirroredLane(lane, sw, sh, width, height);
  const nodeLane = (lane) =>
    mirroredLane(lane, nodes.sourceWidth, nodes.sourceHeight, nodes.width, nodes.height);
  const out = { width, height, typeIds: cells(source.typeIds) };
  if (source.ground !== undefined) {
    out.ground = { patterns: source.ground.patterns, a: cells(source.ground.a), b: cells(source.ground.b) };
  }
  if (source.transitions !== undefined) {
    const { types, a1, b1, a2, b2 } = source.transitions;
    out.transitions = { types, a1: cells(a1), b1: cells(b1), a2: cells(a2), b2: cells(b2) };
  }
  for (const key of ['elevation', 'brightness', 'shore', 'tints']) {
    if (source[key] !== undefined) out[key] = cells(source[key]);
  }
  for (const key of ['continents', 'roughness']) {
    if (source[key] !== undefined) out[key] = nodeLane(source[key]);
  }
  if (source.objects !== undefined) out.objects = mirroredObjects(source.objects, nodes);
  if (source.fishSwarms !== undefined) {
    out.fishSwarms = tiles(nodes.sourceWidth, nodes.sourceHeight, nodes.width, nodes.height).flatMap((tile) =>
      source.fishSwarms.flatMap((swarm) => {
        const at = nodeInTile(swarm.hx, swarm.hy, tile, nodes);
        return at === null ? [] : [{ ...swarm, ...at }];
      }),
    );
  }
  if (source.entities !== undefined) out.entities = tiledEntities(source.entities, nodes);
  return out;
}

/** The placements in row-major node order, each target node taking its mirrored source node's object. */
function mirroredObjects(objects, nodes) {
  const placements = objects.placements;
  const byNode = new Int32Array(nodes.sourceWidth * nodes.sourceHeight).fill(-1);
  for (let i = 0; i < placements.length / PLACEMENT_STRIDE; i++) {
    const at = PLACEMENT_STRIDE * i;
    byNode[placements[at + 1] * nodes.sourceWidth + placements[at]] = i;
  }
  const out = { types: objects.types, placements: [] };
  if (objects.levels !== undefined) out.levels = [];
  if (objects.owners !== undefined) out.owners = [];
  for (let hy = 0; hy < nodes.height; hy++) {
    const row = reflect(hy, nodes.sourceHeight) * nodes.sourceWidth;
    for (let hx = 0; hx < nodes.width; hx++) {
      const i = byNode[row + reflect(hx, nodes.sourceWidth)];
      if (i < 0) continue;
      out.placements.push(hx, hy, placements[PLACEMENT_STRIDE * i + 2]);
      out.levels?.push(objects.levels[i]);
      out.owners?.push(objects.owners[i]);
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
