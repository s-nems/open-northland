import { HALF_CELLS_PER_CELL } from '@open-northland/data';
import type { Seat } from '@open-northland/data/map-format';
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
import { hexDistanceBetween, NODE_FACT, type NodeFactsAnswer } from '@open-northland/sim';
import { depositUnits } from '../../objects/amounts.js';
import type { CatalogueEntry } from '../../objects/catalogue.js';
import type { FootprintOf } from '../start-ground.js';
import type { PlayersView } from '../view.js';

/**
 * What the comparison makes of the Obiekty catalogue's kinds (UI.md "Porównanie startów"): an object of
 * „Drzewa” is a tree; a rock and a deposit hold the units of their good the game gives their level, as
 * „Zasoby złóż” writes them, a deposit's good by the game's name of it.
 */
export function objectMeasure(catalogue: readonly CatalogueEntry[]): ObjectMeasure {
  const kinds = new Map<string, (level: number) => MeasuredObject>();
  for (const entry of catalogue) {
    if (entry.thing !== 'landscape') continue;
    const { kind, level } = entry;
    if (kind.category === 'trees') kinds.set(kind.name, () => ({ column: 'trees' }));
    if (level.kind !== 'amount') continue;
    if (kind.category === 'rocks')
      kinds.set(kind.name, (at) => ({ column: 'stone', units: depositUnits(kind, at) }));
    if (kind.category === 'deposits')
      kinds.set(kind.name, (at) => ({ column: 'deposits', good: level.good, units: depositUnits(kind, at) }));
  }
  return (name, level) => kinds.get(name)?.(level);
}

/** The editor world as the comparison reads it: what every node allows, and the edges walks step along. */
export interface ComparedWorld {
  readonly hexes: NodeFactsAnswer;
  readonly groundEdges: ArrayLike<number>;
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
      readonly contents: StartContents;
      readonly surroundings: Surroundings;
      readonly rival: RivalDistance;
    };

/** The comparison of the main map's starts, measured again only when what it reads changed. */
export interface StartComparison {
  /** Every seat of `view` in number order, measured over `world`. */
  rows(view: PlayersView, world: ComparedWorld): readonly ComparedSeat[];
}

/**
 * The comparison of `model`'s main map: what each seat's start holds, what lies round it, the objects
 * as `measure` reads them and the room to build as the world's facts give it, and the walking route to
 * its nearest rival, a seat in the match outside its team, along the world's ground edges onto the nodes
 * it lets a settler walk, the starts' headquarters walked through. The rows are measured again after a
 * change of the units, the seats, the relations or the world, never per frame.
 */
export function createStartComparison(
  model: MapModel,
  measure: ObjectMeasure,
  footprint: FootprintOf,
): StartComparison {
  const flood = createWalkFlood();
  let measured: { readonly reads: readonly unknown[]; readonly rows: readonly ComparedSeat[] } | null = null;

  function measureSeats(view: PlayersView, world: ComparedWorld): readonly ComparedSeat[] {
    const { width, height, facts } = world.hexes;
    const inside = ({ hx, hy }: StartNode) => hx >= 0 && hy >= 0 && hx < width && hy < height;
    const fact = (node: number, bit: number) => ((facts[node] ?? 0) & bit) !== 0;
    const starts = view.script.seats.flatMap((entry) => {
      const start = entry.type === 'none' ? undefined : view.starts.get(entry.seat);
      return start === undefined ? [] : [{ seat: entry.seat, start }];
    });
    // The walk enters the headquarters it starts and ends in, which stand on the ground it walks.
    const through = new Set<number>();
    for (const { start } of starts) {
      const { hx, hy, house, level } = start.headquarters;
      for (const node of [{ hx, hy }, ...(footprint(house, level, { hx, hy })?.walls ?? [])])
        if (inside(node)) through.add(node.hy * width + node.hx);
    }
    const walking: WalkingGround = {
      width,
      height,
      edges: world.groundEdges,
      enters: (node) => fact(node, NODE_FACT.walk) || through.has(node),
    };
    const { terrain } = model.main;
    // The world stands on the terrain's lattice but while a resize builds the view anew.
    const sameLattice =
      terrain.width * HALF_CELLS_PER_CELL === width && terrain.height * HALF_CELLS_PER_CELL === height;
    const builds = (node: number) => sameLattice && fact(node, NODE_FACT.build);
    const goals: WalkGoal[] = starts.map(({ seat, start }) => ({
      seat,
      hx: start.headquarters.hx,
      hy: start.headquarters.hy,
    }));
    const measuredSeats = new Map(
      starts.map(({ seat, start }) => {
        const at = { hx: start.headquarters.hx, hy: start.headquarters.hy };
        const team = teamOf(view.teams, seat) ?? [seat];
        const row: ComparedSeat = {
          seat,
          state: 'measured',
          contents: startContents(start),
          surroundings: surroundingsOf(terrain, at, builds, measure),
          rival: rivalOf(
            walking,
            at,
            goals.filter((goal) => !team.includes(goal.seat)),
          ),
        };
        return [seat, row];
      }),
    );
    return [...view.script.seats]
      .sort((a, b) => a.seat - b.seat)
      .map(
        (entry): ComparedSeat =>
          measuredSeats.get(entry.seat) ?? {
            seat: entry.seat,
            state: entry.type === 'none' ? 'closed' : 'noStart',
          },
      );
  }

  /** The nearest of `rivals` from `at` along the walking route, else by the straight line. */
  function rivalOf(walking: WalkingGround, at: StartNode, rivals: readonly WalkGoal[]): RivalDistance {
    const route = flood.nearest(walking, at, rivals);
    if (route !== null) return { kind: 'walk', ...route };
    const [nearest] = rivals
      .map((rival) => ({ seat: rival.seat, hexes: hexDistanceBetween(at.hx, at.hy, rival.hx, rival.hy) }))
      .sort((a, b) => a.hexes - b.hexes || a.seat - b.seat);
    return nearest === undefined ? { kind: 'none' } : { kind: 'unreachable', ...nearest };
  }

  return {
    rows(view, world) {
      const reads = [
        view.script.units,
        view.script.seats,
        view.script.relations,
        world.hexes,
        world.groundEdges,
      ];
      if (measured === null || reads.some((read, at) => read !== measured?.reads[at]))
        measured = { reads, rows: measureSeats(view, world) };
      return measured.rows;
    },
  };
}
