import {
  CHEST_TYPES,
  GROUND_LAND,
  GROUND_WATER,
  HALF_CELLS_PER_CELL,
  type MapNode,
  type NodeBox,
  type Seat,
  type SubMapId,
  TRIANGLE_A_NODES,
  TRIANGLE_B_NODES,
} from '@open-northland/data';
import {
  type GroundTable,
  MAX_DICTIONARY_NAMES,
  MAX_FISH_SWARMS,
  nodeKindsInBox,
} from '@open-northland/map-format';
import { halfCellToScreenX, halfCellToScreenY } from '@open-northland/render/data';
import type { Change, History } from '../history/index.js';
import {
  type EditorTerrain,
  type EditStep,
  type MapModel,
  type MapScopeModel,
  NO_OBJECT,
  scopeOf,
} from '../model/index.js';
import { apartPoints } from './apart.js';
import {
  DENSITY_FACTORS,
  GROUND_NAMES,
  GROUNDS,
  type GroundName,
  type HerdSowing,
  type LandscapePart,
  type LandscapeSowing,
  type LevelDraw,
  type PartDraw,
  type ShoalSowing,
  type Sowing,
} from './assortments/sowing.js';
import { SHOAL_FISH } from './fish.js';
import type { FreeNodes, NodeTaker } from './free.js';
import { type AnimalStands, herdNodes, placeAnimals, unitNodes } from './herd.js';
import type { LandscapeKind } from './landscape.js';
import { brushNodes, brushReach, CELL_PX, nodeIndex, onLattice } from './nodes.js';

/** Numbers from 0 up to 1, the same run of them for the same seed; a stroke draws every choice from it. */
type Random = () => number;

/** How „Rozsiej” sows. */
export interface ScatterOptions {
  /** „Rozmiar pędzla”, the brush's width in cells. */
  readonly size: number;
  /** „Gęstość”, 1 to 5. */
  readonly density: number;
  /** „Tylko tam, gdzie to rośnie”: off, only the hard rules stay (land things never on water, fish never
   *  on land). */
  readonly onlyWhereItGrows: boolean;
  /** „Różny wiek”: each plant that grows in stages at an age drawn by the stroke's seed, else at its
   *  draw's level, full grown without one. */
  readonly mixedAges: boolean;
  /** „Skład”: the sowing's parts left on, by their index. */
  readonly parts: ReadonlySet<number>;
  /** „Zastępuj”: a sown landscape object takes the node of the landscape object standing there, of any
   *  kind; a unit, a building and the road still keep theirs. Herds and shoals sow free ground alone. */
  readonly replace: boolean;
}

/** What sowing reads besides the map: the kind of the ground patterns, the content's landscape kinds by
 *  name, which nodes are free for a landscape object and where an animal can stand in the world the view
 *  shows. */
export interface ScatterContent {
  readonly grounds: GroundTable;
  readonly kinds: ReadonlyMap<string, LandscapeKind>;
  readonly free: FreeNodes;
  readonly stands: AnimalStands;
}

/** What keeps a sown thing off a node a stroke would have sown: a unit, a building's walls or the road. */
export type SkippedBy = Exclude<NodeTaker, 'object'>;

/** One thing a stroke sows: a landscape object with its level, one animal of a herd, or a shoal. */
export type Sown =
  | {
      readonly thing: 'landscape';
      readonly hx: number;
      readonly hy: number;
      readonly kind: LandscapeKind;
      readonly level: number;
    }
  | {
      readonly thing: 'animal';
      readonly hx: number;
      readonly hy: number;
      readonly species: string;
      readonly seat?: Seat | undefined;
    }
  | { readonly thing: 'shoal'; readonly hx: number; readonly hy: number; readonly count: number };

/**
 * Why a node takes nothing: its ground is one the sowing's parts left on do not grow on (named by its
 * group, null for a ground no group holds), its slope is too steep, it is water under a land thing or
 * land under a shoal, something stands there, it lies off the map, the map holds the most shoals the
 * format takes, or no animal can walk it.
 */
export type ScatterRefusal =
  | { readonly reason: 'ground'; readonly ground: GroundName | null }
  | { readonly reason: 'steep' | 'water' | 'land' | 'taken' | 'outsideMap' | 'shoalsFull' | 'noWay' };

/** Why a stroke's sowing was not written: the script holds the most units the format takes, the units'
 *  ids ran out, or the terrain's dictionary has no room for another kind. */
export type ScatterWriteRefusal = 'unitsFull' | 'noFreeId' | 'noFreeKind';

/** One stroke of „Rozsiej”. */
export interface ScatterStroke {
  /** Sow under a stamp of the brush centred on node `at`. */
  stamp(at: MapNode): void;
  /** What it sowed so far, in order. */
  readonly sown: readonly Sown[];
  /** How many things it sowed, as the count says them: objects, herds or shoals. */
  readonly count: number;
  /** How many of the objects it sowed stand where a landscape object stood, which they replace. */
  readonly replaced: number;
  /** The most common reason the nodes it covered took nothing; null where none refused. */
  refusal(): ScatterRefusal | null;
  /** How many things it would have sown where a unit, a building or the road stands, by what stands
   *  there. */
  readonly skipped: ReadonlyMap<SkippedBy, number>;
  /** End the stroke: one that sowed nothing sows the free node nearest its first stamp that takes
   *  something, as a click should place what it can. Returns what it sowed. */
  end(): readonly Sown[];
}

/** The share of the brush's radius past which a group thins out to nothing at the outline, so it has no
 *  hard edge. An editor design value. */
const SOLID_REACH = 0.55;
/** The share of the brush's radius it moves off the nearest it came to a node to end the node's pass, and
 *  back from the farthest to begin the next, so a scrub to and fro sows again and the lattice's rounding
 *  does not. An editor design value. */
const PASS_TURN = 0.25;
/** The nodes between the points of the clump pattern, four cells, so a stroke of the brush's usual width
 *  crosses stands and glades rather than lying in one. An editor design value. */
const CLUMP_NODES = 8;
/** How far the clump pattern is stretched round its middle before it is cut at 0 and 1, so it leaves
 *  clearings rather than a gentle haze. An editor design value. */
const CLUMP_CONTRAST = 1.6;
const HALF = 0.5;
/** The 32-bit range a hash maps to 0 up to 1 over. */
const UINT32_RANGE = 2 ** 32;

/** The corners of the triangles touching a node, as steps from it, by the node's place in the lattice's
 *  pattern, which repeats every two nodes across and four rows down. */
const LATTICE_PERIOD = { x: 2, y: 4 } as const;
const CORNERS_OF_TRIANGLE = 3;
const cornerSteps: readonly (readonly (readonly [number, number])[])[] = (() => {
  const steps: (readonly [number, number])[][] = [];
  for (let py = 0; py < LATTICE_PERIOD.y; py++) {
    for (let px = 0; px < LATTICE_PERIOD.x; px++) {
      const found = new Map<string, readonly [number, number]>();
      // A cell's centre node sits on an even row, half a cell east on every other one; a triangle's
      // nodes lie at most two rows below its centre and two nodes either side.
      for (let cy = py - (py % 2) - LATTICE_PERIOD.y; cy <= py; cy += HALF_CELLS_PER_CELL) {
        const shift = (cy / HALF_CELLS_PER_CELL) & 1;
        for (let cx = px - LATTICE_PERIOD.y; cx <= px + LATTICE_PERIOD.y; cx++) {
          if ((cx - shift) % 2 !== 0) continue;
          for (const nodes of [TRIANGLE_A_NODES, TRIANGLE_B_NODES]) {
            if (!nodes.some(([dx, dy]) => cx + dx === px && cy + dy === py)) continue;
            for (const [dx, dy] of nodes.slice(0, CORNERS_OF_TRIANGLE))
              found.set(`${cx + dx - px},${cy + dy - py}`, [cx + dx - px, cy + dy - py]);
          }
        }
      }
      steps.push([...found.values()]);
    }
  }
  return steps;
})();

/** The cells whose vertices are the corners of the triangles touching node `(hx, hy)`. */
function cornerCells(terrain: EditorTerrain, hx: number, hy: number): number[] {
  const steps = cornerSteps[(hy % LATTICE_PERIOD.y) * LATTICE_PERIOD.x + (hx % LATTICE_PERIOD.x)] ?? [];
  const cells: number[] = [];
  for (const [dx, dy] of steps) {
    const row = (hy + dy) / HALF_CELLS_PER_CELL;
    const column = (hx + dx - (row & 1)) / HALF_CELLS_PER_CELL;
    if (row >= 0 && row < terrain.height && column >= 0 && column < terrain.width)
      cells.push(row * terrain.width + column);
  }
  return cells;
}

/** Odd multipliers that spread the bits of a pattern point over the hash, then mix them (32-bit). */
const HASH_X = 0x27d4eb2d;
const HASH_Y = 0x165667b1;
const HASH_MIX = [0x85ebca6b, 0xc2b2ae35] as const;

/** A hash of a point and a seed, 0 up to 1. */
function hashed(x: number, y: number, seed: number): number {
  let h = Math.imul(x, HASH_X) ^ Math.imul(y, HASH_Y) ^ seed;
  h = Math.imul(h ^ (h >>> 15), HASH_MIX[0]);
  h = Math.imul(h ^ (h >>> 13), HASH_MIX[1]);
  return ((h ^ (h >>> 16)) >>> 0) / UINT32_RANGE;
}

/** The clump pattern of a stroke: smooth noise over the lattice, 0 to 1. */
function clumpAt(seed: number, hx: number, hy: number): number {
  const gx = hx / CLUMP_NODES;
  const gy = hy / CLUMP_NODES;
  const x = Math.floor(gx);
  const y = Math.floor(gy);
  const smooth = (t: number) => t * t * (3 - 2 * t);
  const sx = smooth(gx - x);
  const sy = smooth(gy - y);
  const top = hashed(x, y, seed) + (hashed(x + 1, y, seed) - hashed(x, y, seed)) * sx;
  const bottom = hashed(x, y + 1, seed) + (hashed(x + 1, y + 1, seed) - hashed(x, y + 1, seed)) * sx;
  const noise = top + (bottom - top) * sy;
  return Math.min(1, Math.max(0, (noise - HALF) * CLUMP_CONTRAST + HALF));
}

/** How much of the brush's density reaches a node `reach` of the radius from its centre. */
function edgeWeight(reach: number): number {
  return reach <= SOLID_REACH ? 1 : Math.max(0, (1 - reach) / (1 - SOLID_REACH));
}

/** The item of `items` a draw of `random` picks by weight; undefined for none. */
function weighted<Item extends { readonly weight: number }>(
  items: readonly Item[],
  random: Random,
): Item | undefined {
  const total = items.reduce((sum, item) => sum + item.weight, 0);
  let left = random() * total;
  for (const item of items) {
    left -= item.weight;
    if (left < 0) return item;
  }
  return items.at(-1);
}

/** The ground group of each of the terrain's materials, null for one no group holds. */
function materialGrounds(terrain: EditorTerrain): (GroundName | null)[] {
  const groupOf = new Map<string, GroundName>();
  for (const name of GROUND_NAMES) for (const material of GROUNDS[name]) groupOf.set(material, name);
  return terrain.names.materials.map((material) => groupOf.get(material) ?? null);
}

/** The ground kind of each node of `nodes` as the game's lattice reads it, read once for their box, as a
 *  stamp reads the nodes it covers. */
function groundKindsOf(
  terrain: EditorTerrain,
  grounds: GroundTable,
  nodes: readonly number[],
): (node: number) => number {
  const nodeWidth = terrain.width * HALF_CELLS_PER_CELL;
  let box: NodeBox | null = null;
  for (const node of nodes) {
    const hx = node % nodeWidth;
    const hy = Math.floor(node / nodeWidth);
    box =
      box === null
        ? { minHx: hx, maxHx: hx, minHy: hy, maxHy: hy }
        : {
            minHx: Math.min(box.minHx, hx),
            maxHx: Math.max(box.maxHx, hx),
            minHy: Math.min(box.minHy, hy),
            maxHy: Math.max(box.maxHy, hy),
          };
  }
  if (box === null) return () => GROUND_WATER;
  const { minHx, minHy, maxHx } = box;
  const source = {
    width: terrain.width,
    height: terrain.height,
    ground: { names: terrain.names.patterns, a: terrain.lanes.groundA, b: terrain.lanes.groundB },
  };
  const kinds = nodeKindsInBox(source, grounds, box);
  const columns = maxHx - minHx + 1;
  return (node) =>
    kinds[(Math.floor(node / nodeWidth) - minHy) * columns + ((node % nodeWidth) - minHx)] ?? GROUND_WATER;
}

/** What a node offers a sowing of landscape objects: the ground group most of its corners lie on and what
 *  keeps a sown thing off it, or why it takes nothing. */
type LandscapeSpot =
  | { readonly ground: GroundName | null; readonly blocked: SkippedBy | null }
  | ScatterRefusal;

const isRefusal = (spot: LandscapeSpot): spot is ScatterRefusal => 'reason' in spot;

/** Reads what each node of a stamp offers a sowing of landscape objects. */
function landscapeSpots(
  scope: MapScopeModel,
  content: ScatterContent,
  sowing: LandscapeSowing,
  options: ScatterOptions,
) {
  const { terrain } = scope;
  const grounds = materialGrounds(terrain);
  const nodeWidth = terrain.width * HALF_CELLS_PER_CELL;
  const partsOn = sowing.parts.filter((_, at) => options.parts.has(at));
  const grows = new Set(partsOn.flatMap((part) => Object.keys(part.kinds) as GroundName[]));
  const kindsOf = (nodes: readonly number[]) => groundKindsOf(terrain, content.grounds, nodes);
  /** What `node` offers, its ground kind read by `kindOf`. */
  const spotAt = (node: number, kindOf: (node: number) => number): LandscapeSpot => {
    // The ground answers first: a tree over water stays off it whatever stands there.
    const kind = kindOf(node);
    if (kind === GROUND_WATER) return { reason: 'water' };
    if (kind !== GROUND_LAND) return { reason: 'ground', ground: null };
    const cells = cornerCells(terrain, node % nodeWidth, Math.floor(node / nodeWidth));
    const counts = new Map<GroundName | null, number>();
    let low = Number.POSITIVE_INFINITY;
    let high = Number.NEGATIVE_INFINITY;
    for (const cell of cells) {
      const ground = grounds[terrain.lanes.materials[cell] ?? 0] ?? null;
      if (options.onlyWhereItGrows && (ground === null || !grows.has(ground)))
        return { reason: 'ground', ground };
      counts.set(ground, (counts.get(ground) ?? 0) + 1);
      const height = terrain.lanes.elevation[cell] ?? 0;
      low = Math.min(low, height);
      high = Math.max(high, height);
    }
    if (options.onlyWhereItGrows && sowing.steepest !== null && high - low > sowing.steepest)
      return { reason: 'steep' };
    const taker = content.free.takerAt(node % nodeWidth, Math.floor(node / nodeWidth), options.replace);
    if (taker === 'object') return { reason: 'taken' };
    let ground: GroundName | null = null;
    let most = 0;
    for (const name of GROUND_NAMES) {
      const count = counts.get(name) ?? 0;
      if (count > most) {
        most = count;
        ground = name;
      }
    }
    return { ground, blocked: taker };
  };
  /** The parts left on that grow on `ground`; off the switch, every part left on where none does. */
  const partsFor = (ground: GroundName | null): readonly LandscapePart[] => {
    const growing = partsOn.filter((part) => ground !== null && (part.kinds[ground]?.length ?? 0) > 0);
    return growing.length > 0 || options.onlyWhereItGrows ? growing : partsOn;
  };
  /** The graphics of `part` on `ground` the content has; off the switch where the part does not grow
   *  there, those of its first ground. */
  const kindsFor = (part: LandscapePart, ground: GroundName | null): LandscapeKind[] => {
    const names = (ground === null ? undefined : part.kinds[ground]) ?? Object.values(part.kinds)[0] ?? [];
    return names.flatMap((name) => {
      const kind = content.kinds.get(name);
      return kind === undefined || !(kind.ground.anywhere || kind.ground.land) ? [] : [kind];
    });
  };
  return { kindsOf, spotAt, partsFor, kindsFor, nodeWidth };
}

/** Counts reasons and gives the most common. */
function refusalTally() {
  const counts = new Map<string, { readonly refusal: ScatterRefusal; count: number }>();
  return {
    add(refusal: ScatterRefusal): void {
      const key = refusal.reason === 'ground' ? `ground:${refusal.ground}` : refusal.reason;
      const held = counts.get(key);
      if (held === undefined) counts.set(key, { refusal, count: 1 });
      else held.count++;
    },
    most(): ScatterRefusal | null {
      let best: { readonly refusal: ScatterRefusal; count: number } | null = null;
      for (const entry of counts.values()) if (best === null || entry.count > best.count) best = entry;
      return best?.refusal ?? null;
    },
  };
}

/** The share of free nodes that take a thing at the options' density. */
function densityShare(sowing: LandscapeSowing, options: ScatterOptions): number {
  return sowing.share * (DENSITY_FACTORS[options.density - 1] ?? 1);
}

/** The screen distance between herds or shoals at the options' density, in px: closer as the density
 *  grows, so the things per area follow its factor. */
function spacingPx(sowing: HerdSowing | ShoalSowing, options: ScatterOptions): number {
  return (sowing.spacing * CELL_PX) / Math.sqrt(DENSITY_FACTORS[options.density - 1] ?? 1);
}

/**
 * Begin a stroke of `sowing` on `scope`: the brush sows the nodes it covers, each at most one thing and
 * never where something stands, except a landscape object that „Zastępuj” lets take the node of another.
 * A sowing of landscape objects gives a node the chance a click gives it on every pass of the brush over
 * it, so going over a place again sows it denser, as clicking it again does. A free node takes something
 * with a chance of its share at the density, thinning out towards the
 * outline and gathered by a clump pattern the stroke's seed lays; with „Tylko tam, gdzie to rośnie” only
 * where every corner of the node's triangles lies on a ground its parts grow on and the slope is not too
 * steep, and always on land. A sowing of animals sows herds on the brush's nodes where an animal can
 * stand, a sowing of shoals shoals on its water, each one apart from the others at the density's spacing.
 * Every draw comes from `random`, so the same seed and the same stamps sow the same things. A stamp costs
 * the nodes it covers.
 */
export function beginScatter(
  scope: MapScopeModel,
  content: ScatterContent,
  sowing: Sowing,
  options: ScatterOptions,
  random: Random,
): ScatterStroke {
  const sown: Sown[] = [];
  const refusals = refusalTally();
  const skipped = new Map<SkippedBy, number>();
  const tally: StrokeTally = { sown, refusals, skipped, replaced: 0 };
  let count = 0;
  const stamp =
    sowing.sows === 'landscape'
      ? landscapeStamper(scope, content, sowing, options, random, tally)
      : sowing.sows === 'herds'
        ? herdStamper(scope, content, sowing, options, random, tally)
        : shoalStamper(scope, content, sowing, options, tally);
  return {
    stamp(at) {
      count += stamp.stamp(at);
    },
    sown,
    get count() {
      return count;
    },
    get replaced() {
      return tally.replaced;
    },
    refusal: () => refusals.most(),
    skipped,
    end() {
      if (count === 0) count += stamp.fallback();
      return sown;
    },
  };
}

/** A stamper of one kind of sowing: a stamp sows and says how many things it added, and the fallback sows
 *  the one a stroke that sowed nothing may still sow. */
interface Stamper {
  stamp(at: MapNode): number;
  fallback(): number;
}

/** Where a stamper writes what it sowed, why nodes took nothing, what it skipped and how many objects it
 *  sowed in place of another. */
interface StrokeTally {
  readonly sown: Sown[];
  readonly refusals: ReturnType<typeof refusalTally>;
  readonly skipped: Map<SkippedBy, number>;
  replaced: number;
}

/** What a node the brush covers offers: its ground, and what stands on it, which keeps a thing off it. */
interface Offer {
  readonly ground: GroundName | null;
  readonly blocked: SkippedBy | null;
}

/** A node under the brush: what it offers, the draw, 0 to 1, its chance must pass for its pass to sow it,
 *  null between passes, and the brush's reach nearest on the pass, farthest between passes. */
interface Covered extends Offer {
  draw: number | null;
  turn: number;
}

/** The draw node `held` checks with the brush's centre `reach` of the radius away, null between passes: a
 *  pass ends where the brush moves {@link PASS_TURN} off the nearest it came, and the next begins with a
 *  new draw where it comes that far back from the farthest. A node first reached begins one. */
function passDraw(held: Covered, reach: number, random: Random): number | null {
  if (held.draw === null) {
    if (reach > held.turn - PASS_TURN) {
      held.turn = Math.max(held.turn, reach);
      return null;
    }
    held.draw = random();
  } else if (reach > held.turn + PASS_TURN) {
    held.draw = null;
    held.turn = reach;
    return null;
  }
  held.turn = Math.min(held.turn, reach);
  return held.draw;
}

/** The level a sown `kind` stands at: with „Różny wiek” a plant that grows in stages at an age drawn by the
 *  ages its draw names, else at any alike; otherwise at its draw's level, full grown without one. */
function sownLevel(
  kind: LandscapeKind,
  drawn: PartDraw | undefined,
  options: ScatterOptions,
  random: Random,
): number {
  if (options.mixedAges && kind.grows && kind.highest > 1) {
    const age = drawn?.ages === undefined ? undefined : weighted(drawn.ages, random);
    return age?.level ?? 1 + Math.floor(random() * kind.highest);
  }
  return drawn?.level ?? kind.highest;
}

/** Draws one thing of the parts growing on a ground with its level: a part by weight, then a graphic of
 *  it on that ground, weighed where the part weighs its graphics, else any alike. Null where none of its
 *  graphics is in the content. */
function drawing(
  spots: ReturnType<typeof landscapeSpots>,
  options: ScatterOptions,
  random: Random,
): (ground: GroundName | null) => { readonly kind: LandscapeKind; readonly level: number } | null {
  return (ground) => {
    const part = weighted(spots.partsFor(ground), random);
    if (part === undefined) return null;
    const kinds = spots.kindsFor(part, ground);
    const listed = part.draws?.filter((each) => kinds.some((kind) => kind.name === each.name)) ?? [];
    const drawn = listed.length > 0 ? weighted(listed, random) : undefined;
    const kind =
      drawn === undefined
        ? kinds[Math.floor(random() * kinds.length)]
        : kinds.find((each) => each.name === drawn.name);
    return kind === undefined ? null : { kind, level: sownLevel(kind, drawn, options, random) };
  };
}

function landscapeStamper(
  scope: MapScopeModel,
  content: ScatterContent,
  sowing: LandscapeSowing,
  options: ScatterOptions,
  random: Random,
  tally: StrokeTally,
): Stamper {
  const { sown, refusals, skipped } = tally;
  const { terrain } = scope;
  const spots = landscapeSpots(scope, content, sowing, options);
  const share = densityShare(sowing, options);
  const seed = Math.floor(random() * UINT32_RANGE);
  /** What each node the stroke reached offers, read once; null for one that takes nothing. */
  const offers = new Map<number, Offer | null>();
  const covered = new Map<number, Covered>();
  /** The free node nearest the first stamp's centre that takes something, for a stroke that sows none. */
  let first: MapNode | null = null;
  let nearest: { readonly node: number; readonly ground: GroundName | null; readonly reach: number } | null =
    null;
  const draw = drawing(spots, options, random);
  /** Sow one thing of the parts growing on `ground` on `node`; false where none of its graphics is in the
   *  content. */
  const sow = (node: number, ground: GroundName | null): boolean => {
    const drawn = draw(ground);
    if (drawn === null) return false;
    const { kind, level } = drawn;
    if (terrain.lanes.objectType[node] !== NO_OBJECT) tally.replaced++;
    sown.push({
      thing: 'landscape',
      hx: node % spots.nodeWidth,
      hy: Math.floor(node / spots.nodeWidth),
      kind,
      level,
    });
    return true;
  };
  /** The chance node (`hx`, `hy`) takes a thing with the brush's centre `reach` of its radius away. */
  const chanceAt = (hx: number, hy: number, reach: number): number =>
    share * edgeWeight(reach) * (1 - sowing.clumping + 2 * sowing.clumping * clumpAt(seed, hx, hy));
  /** Sow `node`, or count it skipped where something stands, after which it takes nothing more in the
   *  stroke; the count it added. */
  const settle = (node: number, { ground, blocked }: Offer): number => {
    offers.set(node, null);
    if (blocked !== null) {
      skipped.set(blocked, (skipped.get(blocked) ?? 0) + 1);
      return 0;
    }
    return sow(node, ground) ? 1 : 0;
  };
  /** What `node` offers, read from the map the first time the stroke reaches it; null where it takes
   *  nothing. */
  const offerOf = (node: number, kindOf: (node: number) => number, start: MapNode): Offer | null => {
    const read = offers.get(node);
    if (read !== undefined) return read;
    const spot = spots.spotAt(node, kindOf);
    let offer: Offer | null = null;
    if (isRefusal(spot)) refusals.add(spot);
    else if (spots.partsFor(spot.ground).length === 0)
      refusals.add({ reason: 'ground', ground: spot.ground });
    else {
      offer = { ground: spot.ground, blocked: spot.blocked };
      const hx = node % spots.nodeWidth;
      const fromStart = brushReach(start, hx, Math.floor(node / spots.nodeWidth), options.size);
      if (spot.blocked === null && (nearest === null || fromStart < nearest.reach))
        nearest = { node, ground: spot.ground, reach: fromStart };
    }
    offers.set(node, offer);
    return offer;
  };
  return {
    stamp(at) {
      const start = first ?? at;
      first = start;
      const nodes = brushNodes(terrain, at, options.size);
      const kindOf = spots.kindsOf(nodes.filter((node) => !offers.has(node)));
      const under = new Set(nodes);
      // A node the brush left comes back from afar, beginning a pass.
      for (const node of covered.keys()) if (!under.has(node)) covered.delete(node);
      // A node takes a thing as soon as its chance passes its pass's draw, so a stamp shows at once what
      // it sows, and over a pass the node is sown with its chance at the nearest the brush came: a drag
      // sows its middle as densely as a click sows its own, and each pass over a place sows it again.
      let added = 0;
      for (const node of nodes) {
        let held = covered.get(node);
        if (held === undefined) {
          const offer = offerOf(node, kindOf, start);
          if (offer === null) continue;
          held = { ...offer, draw: null, turn: Number.POSITIVE_INFINITY };
          covered.set(node, held);
        }
        const hx = node % spots.nodeWidth;
        const hy = Math.floor(node / spots.nodeWidth);
        const reach = brushReach(at, hx, hy, options.size);
        const draw = passDraw(held, reach, random);
        if (draw === null || draw >= chanceAt(hx, hy, reach)) continue;
        covered.delete(node);
        added += settle(node, held);
      }
      return added;
    },
    fallback() {
      return nearest !== null && sow(nearest.node, nearest.ground) ? 1 : 0;
    },
  };
}

/**
 * A stamper of things a stroke keeps `spacing` px apart on screen, herds or shoals: a stamp tries each node
 * of the brush it covers for the first time in the stroke, the nearest its centre first, so a click sows
 * under the pointer where it can and a wide brush sows as many as fit apart. `sowerFor` reads what a
 * stamp's new nodes need once and sows on one of them, saying whether it did or why it did not.
 */
function apartStamper(
  terrain: EditorTerrain,
  options: ScatterOptions,
  spacing: number,
  refusals: StrokeTally['refusals'],
  sowerFor: (fresh: readonly number[]) => (at: MapNode, node: number) => boolean | ScatterRefusal,
): Stamper {
  const nodeWidth = terrain.width * HALF_CELLS_PER_CELL;
  const seen = new Set<number>();
  const kept = apartPoints(spacing);
  return {
    stamp(at) {
      if (!onLattice(terrain, at.hx, at.hy)) {
        refusals.add({ reason: 'outsideMap' });
        return 0;
      }
      const fresh = brushNodes(terrain, at, options.size)
        .filter((node) => !seen.has(node))
        .map((node) => ({ node, hx: node % nodeWidth, hy: Math.floor(node / nodeWidth) }))
        .map((each) => ({ ...each, reach: brushReach(at, each.hx, each.hy, options.size) }))
        .sort((a, b) => a.reach - b.reach);
      const sowAt = sowerFor(fresh.map(({ node }) => node));
      let added = 0;
      for (const { node, hx, hy } of fresh) {
        seen.add(node);
        const x = halfCellToScreenX(hx, hy);
        const y = halfCellToScreenY(hy);
        if (kept.near(x, y)) continue;
        const sown = sowAt({ hx, hy }, node);
        if (sown === true) {
          kept.add(x, y);
          added++;
        } else if (sown !== false) refusals.add(sown);
      }
      return added;
    },
    fallback: () => 0,
  };
}

function herdStamper(
  scope: MapScopeModel,
  content: ScatterContent,
  sowing: HerdSowing,
  options: ScatterOptions,
  random: Random,
  { sown, refusals }: StrokeTally,
): Stamper {
  const { terrain } = scope;
  const taken = new Set(unitNodes(terrain, scope.script.units));
  const parts = sowing.parts.filter((_, at) => options.parts.has(at));
  return apartStamper(terrain, options, spacingPx(sowing, options), refusals, () => (at) => {
    if (!content.stands(at.hx, at.hy)) return { reason: 'noWay' };
    const part = weighted(parts, random);
    if (part === undefined) return false;
    const { least, most } = part.herd;
    const size = least + Math.floor(random() * (most - least + 1));
    const nodes = herdNodes(terrain, taken, at, size, content.stands);
    if (nodes.length === 0) return { reason: 'taken' };
    for (const node of nodes) {
      taken.add(nodeIndex(terrain, node.hx, node.hy));
      sown.push({ thing: 'animal', ...node, species: part.species, seat: sowing.seat });
    }
    return true;
  });
}

function shoalStamper(
  scope: MapScopeModel,
  content: ScatterContent,
  sowing: ShoalSowing,
  options: ScatterOptions,
  { sown, refusals }: StrokeTally,
): Stamper {
  const { terrain } = scope;
  const held = new Set(terrain.fish.map(({ hx, hy }) => nodeIndex(terrain, hx, hy)));
  return apartStamper(terrain, options, spacingPx(sowing, options), refusals, (fresh) => {
    const kindOf = groundKindsOf(terrain, content.grounds, fresh);
    return ({ hx, hy }, node) => {
      if (terrain.fish.length + sown.length >= MAX_FISH_SWARMS) return { reason: 'shoalsFull' };
      if (kindOf(node) !== GROUND_WATER) return { reason: 'land' };
      if (held.has(node)) return { reason: 'taken' };
      held.add(node);
      sown.push({ thing: 'shoal', hx, hy, count: SHOAL_FISH.initial });
      return true;
    };
  });
}

/**
 * How many things one click of `sowing` at node `at` sows, about: the chance of each free node it may sow
 * summed, at least one where any node takes something; with the reason none does where none does. Its
 * cost is a stamp's.
 */
export function scatterEstimate(
  scope: MapScopeModel,
  content: ScatterContent,
  sowing: Sowing,
  options: ScatterOptions,
  at: MapNode,
): { readonly count: number; readonly refusal: ScatterRefusal | null } {
  if (sowing.sows !== 'landscape') {
    // A click sows the herds or shoals that fit apart under the brush; a fixed draw says how many.
    const stroke = beginScatter(scope, content, sowing, options, () => 0);
    stroke.stamp(at);
    return { count: stroke.count, refusal: stroke.count > 0 ? null : stroke.refusal() };
  }
  const spots = landscapeSpots(scope, content, sowing, options);
  const share = densityShare(sowing, options);
  const nodes = brushNodes(scope.terrain, at, options.size);
  const kindOf = spots.kindsOf(nodes);
  const refusals = refusalTally();
  let expected = 0;
  let open = 0;
  for (const node of nodes) {
    const spot = spots.spotAt(node, kindOf);
    if (isRefusal(spot)) {
      refusals.add(spot);
      continue;
    }
    if (spot.blocked !== null || spots.partsFor(spot.ground).length === 0) {
      refusals.add(spot.blocked !== null ? { reason: 'taken' } : { reason: 'ground', ground: spot.ground });
      continue;
    }
    open++;
    expected +=
      share *
      edgeWeight(brushReach(at, node % spots.nodeWidth, Math.floor(node / spots.nodeWidth), options.size));
  }
  return open === 0
    ? { count: 0, refusal: refusals.most() }
    : { count: Math.max(1, Math.round(expected)), refusal: null };
}

/** What one click of single placing of a set puts on a node: a landscape object at a level, one animal of
 *  a species, or a shoal. */
export type Drawn =
  | { readonly thing: 'landscape'; readonly kind: LandscapeKind; readonly level: number }
  | { readonly thing: 'animal'; readonly species: string }
  | { readonly thing: 'shoal' };

/** An odd step between the seeds of one node's draws, so a node's draws and a nearby seed's do not meet. */
const DRAW_STEP = 0x9e3779b9;

/** Numbers 0 up to 1 for node `at` under `seed`: the same run for the same node and seed. */
function nodeRandom(at: MapNode, seed: number): Random {
  let draws = 0;
  return () => hashed(at.hx, at.hy, seed + Math.imul(++draws, DRAW_STEP));
}

/**
 * What one click of single placing of `sowing` puts on node `at` under draw `seed`, as a stroke would draw
 * it there: a landscape object of the parts left on that grow on the ground there, at its level; one
 * animal of a species drawn by weight; or a shoal. The same for the same node and seed, another for
 * another node. Why the node takes none of a landscape sowing's things; what stands on it is the
 * placement's to say. Its cost is the node's surroundings.
 */
export function drawnAt(
  scope: MapScopeModel,
  content: ScatterContent,
  sowing: Sowing,
  options: ScatterOptions,
  at: MapNode,
  seed: number,
): Drawn | ScatterRefusal {
  if (!onLattice(scope.terrain, at.hx, at.hy)) return { reason: 'outsideMap' };
  const random = nodeRandom(at, seed);
  if (sowing.sows === 'shoals') return { thing: 'shoal' };
  if (sowing.sows === 'herds') {
    const part = weighted(
      sowing.parts.filter((_, index) => options.parts.has(index)),
      random,
    );
    return part === undefined ? { reason: 'noWay' } : { thing: 'animal', species: part.species };
  }
  const spots = landscapeSpots(scope, content, sowing, { ...options, replace: true });
  const node = nodeIndex(scope.terrain, at.hx, at.hy);
  const spot = spots.spotAt(node, spots.kindsOf([node]));
  if (isRefusal(spot)) return spot;
  const drawn = drawing(spots, options, random)(spot.ground);
  return drawn === null ? { reason: 'ground', ground: spot.ground } : { thing: 'landscape', ...drawn };
}

/** The level of `levels` drawn for node `at` under `seed`, by their weights: the same for the same node
 *  and seed. Undefined for none. */
export const drawnLevelAt = (levels: readonly LevelDraw[], at: MapNode, seed: number): number | undefined =>
  weighted(levels, nodeRandom(at, seed))?.level;

/**
 * Write what a stroke sowed on the main map or sub-map `subMap` as one undo step named by `step`: the
 * landscape objects or the shoals as one terrain edit, each object taking off the one it replaces with its
 * level and owner, a chest sown holding nothing, the animals as one edit of the script. Returns why
 * it wrote nothing where it could not; a stroke that sowed nothing writes nothing. The step's change is
 * recorded in `history`.
 */
export function writeScatter(
  model: MapModel,
  history: History,
  subMap: SubMapId | null,
  sown: readonly Sown[],
  step: EditStep,
): ScatterWriteRefusal | null {
  if (sown.length === 0) return null;
  const animals = sown.flatMap((thing) => (thing.thing === 'animal' ? [thing] : []));
  if (animals.length > 0) {
    const refusal = placeAnimals(model, history, subMap, animals, step);
    return refusal === 'unitsFull' || refusal === 'noFreeId' ? refusal : null;
  }
  const { terrain } = scopeOf(model, subMap);
  const known = new Set(terrain.names.objects);
  const added = new Set(
    sown.flatMap((thing) =>
      thing.thing === 'landscape' && !known.has(thing.kind.name) ? [thing.kind.name] : [],
    ),
  );
  if (terrain.names.objects.length + added.size > MAX_DICTIONARY_NAMES) return 'noFreeKind';
  const edit = model.editTerrain(subMap);
  let change: Change | null = null;
  try {
    for (const thing of sown) {
      if (thing.thing === 'shoal') edit.addFish(thing);
      if (thing.thing !== 'landscape') continue;
      const node = nodeIndex(terrain, thing.hx, thing.hy);
      if (terrain.lanes.objectType[node] !== NO_OBJECT) edit.set('objectType', node, NO_OBJECT);
      edit.set('objectType', node, edit.nameIndex('objects', thing.kind.name));
      edit.set('objectLevel', node, thing.level);
      if (thing.kind.chest) edit.set('objectChest', node, CHEST_TYPES.empty);
    }
  } finally {
    change = edit.finish(step);
  }
  if (change !== null) history.record(change);
  return null;
}
