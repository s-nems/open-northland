import type { Seat } from '@open-northland/data';
import { HALF_CELLS_PER_CELL } from '@open-northland/data';
import type { ScriptDocument } from '@open-northland/data/map-format';
import type { EditorTerrain } from '../../model/index.js';
import type { BuildingGround, StartNode } from '../placing.js';
import { stanceOf } from '../relations.js';
import { startOf } from '../start-units.js';
import type { HeadquartersTest } from '../starts.js';
import {
  goodsIn,
  type ObjectMeasure,
  type StartContents,
  type Surroundings,
  seatCounts,
  surroundingsOf,
} from './measure.js';
import type { WalkFlood, WalkGoal, WalkingGround } from './walk.js';

type Unit = ScriptDocument['units'][number];

type Building = Extract<Unit, { readonly kind: 'building' }>;

/** The world the comparison measures on, node by node of the half-cell lattice, row-major. */
export interface ComparedGround {
  readonly width: number;
  readonly height: number;
  /** Each node's open `HEX_EDGE` bits: the ground lattice's edges, the steps the ground allows. */
  readonly edges: ArrayLike<number>;
  /** Whether a settler may walk onto the node, as what stands on the map lets it. */
  walks(node: number): boolean;
  /** Whether a building's walls may stand on the node. */
  builds(node: number): boolean;
  /** The ground building `house` at `level` takes with its anchor at `at`; null for one without a
   *  footprint. */
  footprint(house: string, level: number, at: StartNode): BuildingGround | null;
  /** The hexes from one node to another in a straight line. */
  hexesBetween(from: StartNode, to: StartNode): number;
}

/** The map a comparison reads: its script, its terrain, the world over them and what the objects are. */
interface ComparedMap {
  readonly script: ScriptDocument;
  readonly terrain: EditorTerrain;
  readonly ground: ComparedGround;
  readonly isHeadquarters: HeadquartersTest;
  readonly measure: ObjectMeasure;
}

/** The nearest rival of a start: none to race, one reached by the walking route, or the nearest by the
 *  straight line where the ground joins none. */
type RivalDistance =
  | { readonly kind: 'none' }
  | { readonly kind: 'walk'; readonly seat: Seat; readonly hexes: number }
  | { readonly kind: 'unreachable'; readonly seat: Seat; readonly hexes: number };

/** Where a seat starts: its headquarters, or without one where its units start. */
export interface StartPlace {
  readonly at: StartNode;
  readonly by: 'headquarters' | 'units';
}

/** A seat's row of the comparison: a closed seat is not in the match, a seat without a unit has no start
 *  to measure. */
export type ComparedSeat =
  | { readonly seat: Seat; readonly state: 'closed' | 'noStart' }
  | {
      readonly seat: Seat;
      readonly state: 'measured';
      readonly start: StartPlace;
      readonly contents: StartContents;
      readonly surroundings: Surroundings;
      readonly rival: RivalDistance;
    };

/** A seat's start as the comparison measures it: its place, the building it starts in, if any, the
 *  goods its start holds, and the nodes a rival's walk to it ends on: its headquarters, else each of
 *  its units, a building's walls with it. */
interface SeatStart {
  readonly seat: Seat;
  readonly place: StartPlace;
  readonly building: Building | undefined;
  readonly goods: number;
  readonly reached: readonly StartNode[];
}

/** Where a seat without a headquarters starts, as the game opens its view on a start: its first person
 *  on foot, else its first vehicle, its crew aboard, else its first building, else its first unit of
 *  `own`, the seat's units. */
export function unitsStart(own: readonly Unit[]): Unit | undefined {
  return (
    own.find((unit) => unit.kind === 'person' && unit.crews?.inside !== true) ??
    own.find((unit) => unit.kind === 'vehicle') ??
    own.find((unit) => unit.kind === 'building') ??
    own[0]
  );
}

/** The start of each seat in the match that owns a unit: its headquarters' start, else where its units
 *  start. */
function seatStarts(map: ComparedMap): SeatStart[] {
  const { script, ground } = map;
  const bySeat = new Map<Seat, Unit[]>();
  for (const unit of script.units) {
    if (unit.seat === 'wild') continue;
    const own = bySeat.get(unit.seat);
    if (own === undefined) bySeat.set(unit.seat, [unit]);
    else own.push(unit);
  }
  return script.seats.flatMap((entry): SeatStart[] => {
    if (entry.control === 'none') return [];
    const start = startOf(script, entry.seat, map.isHeadquarters, ground.width, ground.height);
    if (start !== null) {
      const { hx, hy } = start.headquarters;
      const place = { at: { hx, hy }, by: 'headquarters' } as const;
      const building = start.headquarters;
      return [{ seat: entry.seat, place, building, goods: goodsIn(start.units), reached: [place.at] }];
    }
    const own = bySeat.get(entry.seat) ?? [];
    const unit = unitsStart(own);
    if (unit === undefined) return [];
    const place = { at: { hx: unit.hx, hy: unit.hy }, by: 'units' } as const;
    const building = unit.kind === 'building' ? unit : undefined;
    const reached = own.flatMap((each) => {
      const node = { hx: each.hx, hy: each.hy };
      const walls =
        each.kind === 'building' ? (ground.footprint(each.house, each.level, node)?.walls ?? []) : [];
      return [node, ...walls];
    });
    return [{ seat: entry.seat, place, building, goods: goodsIn(own), reached }];
  });
}

/** Where a building's walls may stand on `map`'s terrain: nowhere while a resize builds the world anew
 *  on another lattice. */
function buildsOn({ terrain, ground }: ComparedMap): (node: number) => boolean {
  const sameLattice =
    terrain.width * HALF_CELLS_PER_CELL === ground.width &&
    terrain.height * HALF_CELLS_PER_CELL === ground.height;
  return (node) => sameLattice && ground.builds(node);
}

/** `rows` of {@link compareStarts} over `map` with each start's surroundings measured within `radius`
 *  hexes instead, the rest kept: the walks to the rivals do not depend on the radius. */
export function withRadius(
  map: ComparedMap,
  rows: readonly ComparedSeat[],
  radius: number,
): readonly ComparedSeat[] {
  const builds = buildsOn(map);
  return rows.map((row) =>
    row.state === 'measured'
      ? { ...row, surroundings: surroundingsOf(map.terrain, row.start.at, builds, map.measure, radius) }
      : row,
  );
}

/**
 * Every seat of `map` in number order: the people and buildings it has, where it starts and the goods its
 * start holds, what lies within `radius` hexes of its start, the objects as the map's measure reads them and
 * the room to build as the ground gives it, and the walking route to its nearest rival ({@link rivalGoals})
 * along the ground's edges onto the nodes a settler walks, the buildings starts stand in walked through.
 * `flood` keeps the walks' scratch.
 */
export function compareStarts(map: ComparedMap, flood: WalkFlood, radius: number): readonly ComparedSeat[] {
  const { script, terrain, ground } = map;
  const { width, height } = ground;
  const inside = ({ hx, hy }: StartNode) => hx >= 0 && hy >= 0 && hx < width && hy < height;
  const starts = seatStarts(map);
  // The walk enters the buildings it starts and ends in, which stand on the ground it walks.
  const through = new Set<number>();
  for (const { building } of starts) {
    if (building === undefined) continue;
    const { hx, hy, house, level } = building;
    for (const node of [{ hx, hy }, ...(ground.footprint(house, level, { hx, hy })?.walls ?? [])])
      if (inside(node)) through.add(node.hy * width + node.hx);
  }
  const walking: WalkingGround = {
    width,
    height,
    edges: ground.edges,
    enters: (node) => ground.walks(node) || through.has(node),
  };
  const builds = buildsOn(map);
  const counts = seatCounts(script.units);
  const measured = new Map(
    starts.map(({ seat, place, goods }) => {
      const { at } = place;
      const rivals = starts.flatMap((other) => rivalGoals(script, seat, other));
      const row: ComparedSeat = {
        seat,
        state: 'measured',
        start: place,
        contents: { people: 0, buildings: 0, ...counts.get(seat), goods },
        surroundings: surroundingsOf(terrain, at, builds, map.measure, radius),
        rival: rivalOf(flood.nearest(walking, at, rivals), at, rivals, ground),
      };
      return [seat, row];
    }),
  );
  return [...script.seats]
    .sort((a, b) => a.seat - b.seat)
    .map(
      (entry): ComparedSeat =>
        measured.get(entry.seat) ?? {
          seat: entry.seat,
          state: entry.control === 'none' ? 'closed' : 'noStart',
        },
    );
}
/**
 * The nodes of `other` a walk from `seat`'s start races to: those of an enemy, at its headquarters or
 * else each of its units; of a neutral seat, a pair the map writes no stance for included, its
 * headquarters alone; of a friend, none.
 */
function rivalGoals(script: ScriptDocument, seat: Seat, other: SeatStart): WalkGoal[] {
  if (other.seat === seat) return [];
  const stance = stanceOf(script, seat, other.seat);
  const counts = stance === 'enemy' || (stance === 'neutral' && other.place.by === 'headquarters');
  return counts ? other.reached.map((node) => ({ seat: other.seat, ...node })) : [];
}

/** The rival the walk reached from `at`, else the nearest of `rivals` in a straight line. */
function rivalOf(
  route: { readonly seat: Seat; readonly hexes: number } | null,
  at: StartNode,
  rivals: readonly WalkGoal[],
  ground: ComparedGround,
): RivalDistance {
  if (route !== null) return { kind: 'walk', ...route };
  const [nearest] = rivals
    .map((rival) => ({ seat: rival.seat, hexes: ground.hexesBetween(at, rival) }))
    .sort((a, b) => a.hexes - b.hexes || a.seat - b.seat);
  return nearest === undefined ? { kind: 'none' } : { kind: 'unreachable', ...nearest };
}
