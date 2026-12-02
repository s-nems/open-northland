import { hexDistanceBetween } from '@open-northland/data';
import type { MapScopeModel } from '@open-northland/editor/model';
import {
  type ComparedGround,
  type ComparedSeat,
  compareStarts,
  createWalkFlood,
  type ObjectMeasure,
  withRadius,
} from '@open-northland/editor/players';
import { NODE_FACT, type NodeFactsAnswer } from '@open-northland/sim';
import type { PlayerChoices } from '../../../units/choices.js';

/** The editor world as the comparison reads it: what every node allows, and the edges walks step along. */
export interface ComparedWorld {
  readonly hexes: NodeFactsAnswer;
  readonly groundEdges: ArrayLike<number>;
}

/** The comparison of the starts of the main map or a sub-map, measured again only when what it reads
 *  changed. */
export interface StartComparison {
  /** Every seat of the scope in number order, measured over `world` within `radius` hexes of each start. */
  rows(world: ComparedWorld, radius: number): readonly ComparedSeat[];
  /** Let go of the rows, the world they read and the walks' scratch; the next rows measure anew. */
  release(): void;
}

/**
 * The comparison of the starts of `scope` ({@link compareStarts}) over the editor world: a settler walks
 * the nodes the world's facts let it, a building's walls stand where they let building, the objects as
 * `measure` reads them. The rows are measured again after a change of the units, the seats, the
 * relations or the world, never per frame; a change of the radius measures the surroundings alone.
 */
export function createStartComparison(
  scope: Pick<MapScopeModel, 'script' | 'terrain'>,
  measure: ObjectMeasure,
  choices: Pick<PlayerChoices, 'footprint' | 'isHeadquarters'>,
): StartComparison {
  const flood = createWalkFlood();
  let measured: {
    readonly reads: readonly unknown[];
    readonly radius: number;
    readonly rows: readonly ComparedSeat[];
  } | null = null;

  function groundOf(world: ComparedWorld): ComparedGround {
    const { width, height, facts } = world.hexes;
    const fact = (node: number, bit: number) => ((facts[node] ?? 0) & bit) !== 0;
    return {
      width,
      height,
      edges: world.groundEdges,
      walks: (node) => fact(node, NODE_FACT.walk),
      builds: (node) => fact(node, NODE_FACT.build),
      footprint: choices.footprint,
      hexesBetween: (from, to) => hexDistanceBetween(from.hx, from.hy, to.hx, to.hy),
    };
  }

  return {
    rows(world, radius) {
      const { script, terrain } = scope;
      const reads = [script.units, script.seats, script.relations, world.hexes, world.groundEdges];
      const same = measured !== null && reads.every((read, at) => read === measured?.reads[at]);
      if (same && measured?.radius === radius) return measured.rows;
      const map = {
        script,
        terrain,
        ground: groundOf(world),
        isHeadquarters: choices.isHeadquarters,
        measure,
      };
      const rows =
        same && measured !== null
          ? withRadius(map, measured.rows, radius)
          : compareStarts(map, flood, radius);
      measured = { reads, radius, rows };
      return rows;
    },
    release() {
      measured = null;
      flood.release();
    },
  };
}
