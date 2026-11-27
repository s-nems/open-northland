import { HALF_CELLS_PER_CELL } from '@open-northland/data';
import { type GroundTable, groundLatticeOf, type Seat } from '@open-northland/data/map-format';
import type { MapModel } from '@open-northland/editor/model';
import {
  createWalkFlood,
  type MeasuredObject,
  type ObjectMeasure,
  type StartContents,
  type StartNode,
  type Surroundings,
  startContents,
  surroundingsOf,
  teamOf,
  type WalkGoal,
  type WalkingGround,
} from '@open-northland/editor/players';
import { hexDistanceBetween, NODE_FACT } from '@open-northland/sim';
import { depositUnits } from '../../objects/amounts.js';
import type { CatalogueEntry } from '../../objects/catalogue.js';
import type { FootprintOf, StartWorld } from '../start-ground.js';
import type { PlayersView } from '../view.js';

/** What the comparison reads of the content: the kinds of the ground and what each landscape object is
 *  to it, a deposit's good by the game's name of it. */
export interface ComparisonContent {
  readonly grounds: GroundTable;
  readonly measure: ObjectMeasure;
}

/**
 * What the comparison makes of the Obiekty catalogue's kinds (UI.md "Porównanie startów"): an object of
 * „Drzewa” is a tree; a rock and a deposit hold the units of their good the game gives their level, as
 * „Zasoby złóż” writes them.
 */
export function comparisonContent(content: {
  readonly catalogue: readonly CatalogueEntry[];
  readonly grounds: GroundTable;
}): ComparisonContent {
  const kinds = new Map<string, (level: number) => MeasuredObject>();
  for (const entry of content.catalogue) {
    if (entry.thing !== 'landscape') continue;
    const { kind, level } = entry;
    if (kind.category === 'trees') kinds.set(kind.name, () => ({ column: 'trees' }));
    if (level.kind !== 'amount') continue;
    if (kind.category === 'rocks')
      kinds.set(kind.name, (at) => ({ column: 'stone', units: depositUnits(kind, at) }));
    if (kind.category === 'deposits')
      kinds.set(kind.name, (at) => ({
        column: 'deposits',
        good: level.good,
        units: depositUnits(kind, at),
      }));
  }
  return {
    grounds: content.grounds,
    measure: (name, level) => kinds.get(name)?.(level),
  };
}

/** The nearest rival of a start: none to race, one reached by the walking route, or the nearest by the
 *  straight line where the ground joins none. */
export type RivalDistance =
  | { readonly kind: 'none' }
  | { readonly kind: 'walk'; readonly seat: Seat; readonly hexes: number }
  | { readonly kind: 'unreachable'; readonly seat: Seat; readonly hexes: number };

/** A seat's row of the comparison: a closed seat is not in the match, a seat without a headquarters has
 *  no start to measure. */
export type ComparedSeat =
  | { readonly seat: Seat; readonly state: 'closed' | 'noStart' }
  | {
      readonly seat: Seat;
      readonly state: 'measured';
      readonly at: StartNode;
      readonly contents: StartContents;
      readonly surroundings: Surroundings;
      readonly rival: RivalDistance;
    };

/** The comparison of the main map's starts, measured again only when what it reads changed. */
export interface StartComparison {
  /** Every seat of `view` in number order, measured over `world`. */
  rows(view: PlayersView, world: StartWorld): readonly ComparedSeat[];
  dispose(): void;
}

/**
 * The comparison of `model`'s main map: the start contents of each seat's start, what lies round it as
 * `content` reads the objects and the world's facts the ground, and the walking route to its nearest
 * rival, a seat in the match outside its team, over the ground lattice's edges and the nodes the world
 * lets a settler walk, the starts' headquarters walked through. The ground lattice is read again after
 * a change of the ground; the rows after a change of the units, the seats, the relations, the world or
 * the lattice, never per frame.
 */
export function createStartComparison(
  model: MapModel,
  content: ComparisonContent,
  footprint: FootprintOf,
): StartComparison {
  let lattice: Uint8Array | null = null;
  const stop = model.listen((change) => {
    if (change.subMap !== null) return;
    const ground =
      change.kind === 'terrain' ||
      (change.kind === 'cells' && (change.lane === 'groundA' || change.lane === 'groundB')) ||
      (change.kind === 'names' && change.dictionary === 'patterns');
    if (ground) lattice = null;
  });
  const edgesOf = (): Uint8Array => {
    if (lattice !== null) return lattice;
    const { width, height, names, lanes } = model.main.terrain;
    const ground = { patterns: names.patterns, a: lanes.groundA, b: lanes.groundB };
    lattice = groundLatticeOf(width, height, ground, content.grounds).edges;
    return lattice;
  };
  const flood = createWalkFlood();
  let measured: {
    readonly reads: readonly unknown[];
    readonly rows: readonly ComparedSeat[];
  } | null = null;

  function measureSeats(view: PlayersView, world: StartWorld, edges: Uint8Array): readonly ComparedSeat[] {
    const { terrain } = model.main;
    const width = terrain.width * HALF_CELLS_PER_CELL;
    const height = terrain.height * HALF_CELLS_PER_CELL;
    const { facts } = world.hexes;
    const sameLattice = world.hexes.width === width && world.hexes.height === height;
    const fact = (node: number, bit: number) => sameLattice && ((facts[node] ?? 0) & bit) !== 0;
    const open = view.script.seats.filter((entry) => entry.type !== 'none');
    const starts = open.flatMap((entry) => {
      const start = view.starts.get(entry.seat);
      return start === undefined ? [] : [{ seat: entry.seat, start }];
    });
    // The walk enters the headquarters it starts and ends in, which stand on the ground it walks.
    const through = new Set<number>();
    for (const { start } of starts) {
      const { hx, hy, house, level } = start.headquarters;
      through.add(hy * width + hx);
      for (const wall of footprint(house, level, { hx, hy })?.walls ?? []) {
        if (wall.hx >= 0 && wall.hy >= 0 && wall.hx < width && wall.hy < height)
          through.add(wall.hy * width + wall.hx);
      }
    }
    const walking: WalkingGround = {
      width,
      height,
      edges,
      enters: (node) => fact(node, NODE_FACT.walk) || through.has(node),
    };
    const builds = (node: number) => fact(node, NODE_FACT.build);
    const goals: WalkGoal[] = starts.map(({ seat, start }) => ({
      seat,
      hx: start.headquarters.hx,
      hy: start.headquarters.hy,
    }));
    const measuredSeats = new Map(
      starts.map(({ seat, start }) => {
        const at = { hx: start.headquarters.hx, hy: start.headquarters.hy };
        const team = teamOf(view.teams, seat) ?? [seat];
        const rivals = goals.filter((goal) => !team.includes(goal.seat));
        return [
          seat,
          {
            seat,
            state: 'measured' as const,
            at,
            contents: startContents(start),
            surroundings: surroundingsOf(terrain, at, builds, content.measure),
            rival: rivalOf(walking, at, rivals),
          },
        ];
      }),
    );
    return [...view.script.seats]
      .sort((a, b) => a.seat - b.seat)
      .map(
        (entry) =>
          measuredSeats.get(entry.seat) ?? {
            seat: entry.seat,
            state: entry.type === 'none' ? ('closed' as const) : ('noStart' as const),
          },
      );
  }

  /** The nearest of `rivals` from `at` along the walking route, else by the straight line. */
  function rivalOf(walking: WalkingGround, at: StartNode, rivals: readonly WalkGoal[]): RivalDistance {
    if (rivals.length === 0) return { kind: 'none' };
    const route = flood.nearest(walking, at, rivals);
    if (route !== null) return { kind: 'walk', ...route };
    const [nearest] = rivals
      .map((rival) => ({ seat: rival.seat, hexes: hexDistanceBetween(at.hx, at.hy, rival.hx, rival.hy) }))
      .sort((a, b) => a.hexes - b.hexes || a.seat - b.seat);
    return nearest === undefined ? { kind: 'none' } : { kind: 'unreachable', ...nearest };
  }

  return {
    rows(view, world) {
      const edges = edgesOf();
      const reads = [view.script.units, view.script.seats, view.script.relations, world.hexes, edges];
      if (measured !== null && reads.every((read, at) => read === measured?.reads[at])) return measured.rows;
      measured = { reads, rows: measureSeats(view, world, edges) };
      return measured.rows;
    },
    dispose: () => stop(),
  };
}
