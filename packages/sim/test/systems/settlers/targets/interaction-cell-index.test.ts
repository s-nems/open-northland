import { hexDistanceBetween } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { Building, Owner, Position, sameSideAs } from '../../../../src/components/index.js';
import type { Entity } from '../../../../src/ecs/world.js';
import { ONE, positionOfNode, type Simulation } from '../../../../src/index.js';
import { NO_WALK, type SpatialGate, type WalkLengths } from '../../../../src/nav/node-circle.js';
import type { NodeId } from '../../../../src/nav/terrain/index.js';
import {
  InteractionCellIndex,
  nearestByCell,
  type Qualified,
} from '../../../../src/systems/settlers/targets/cell-index.js';
import { interactionCell } from '../../../../src/systems/settlers/targets/index.js';
import type { RankFrom } from '../../../../src/systems/spatial/walk-rank.js';
import { standingHouse } from '../../../fixtures/buildings.js';
import { STONE, STONE_ATOMIC, TEST_HUT, VIKING } from '../../footprint/resource-footprint/content.js';
import {
  ctxOf,
  grassMap,
  mappedSim,
  placeGroundDrop,
  placeResource,
  terrainOf,
} from '../../footprint/resource-footprint/support.js';

// The ring index against the linear scan it accelerates: door-bucketed huts and loose piles (some lying
// on a stone, so their cell is the stone's work cell) past the small-list threshold, on a map wider than
// the ring cap, under random filters, gates, vetoes and owner sides.

interface Layout {
  readonly cellsW: number;
  readonly cellsH: number;
  readonly stones: number;
  readonly piles: number;
  readonly huts: number;
}

const SMALL: Layout = { cellsW: 64, cellsH: 40, stones: 40, piles: 260, huts: 110 };
/** Many search blocks wide and sparse, so the searches past the ring cap cross several blocks. */
const WIDE: Layout = { cellsW: 200, cellsH: 150, stones: 60, piles: 220, huts: 120 };
const QUERIES = 100;
/** Manhattan offsets of a probe from its lone target: from a few nodes inside the ring cap to past it. */
const RING_CAP_PROBE_MIN = 40;
const RING_CAP_PROBE_SPAN = 30;
const PLAYERS = 3;
/** The synthetic walk's longest length, and the share of nodes it leaves unreached or sends on a detour. */
const WALK_MAX_STEPS = 75;
const WALK_UNREACHED_ONE_IN = 6;
const WALK_DETOUR_SPAN = 30;
/** One query in this many is asked again under the walk, to keep the suite's time. */
const WALK_QUERY_EVERY = 3;

/** A deterministic LCG, so a failure replays. */
function rng(seed: number): (n: number) => number {
  let s = seed >>> 0;
  return (n) => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s % n;
  };
}

function hutAt(sim: Simulation, x: number, y: number): Entity {
  const e = sim.world.create();
  sim.world.add(e, Position, positionOfNode(x, y));
  sim.world.add(e, Building, { ...standingHouse(sim.content, TEST_HUT, VIKING), built: ONE, level: 0 });
  return e;
}

function world(seed: number, layout: Layout = SMALL) {
  const nodesW = layout.cellsW * 2;
  const nodesH = layout.cellsH * 2;
  const sim = mappedSim(grassMap(layout.cellsW, layout.cellsH));
  const terrain = terrainOf(sim);
  const roll = rng(seed);
  const stones: Array<{ x: number; y: number }> = [];
  for (let i = 0; i < layout.stones; i++) {
    const at = { x: 2 + roll(nodesW - 4), y: 2 + roll(nodesH - 4) };
    placeResource(sim, STONE, STONE_ATOMIC, at.x, at.y);
    stones.push(at);
  }
  for (let i = 0; i < layout.piles; i++) {
    const stone = roll(4) === 0 ? stones[roll(stones.length)] : undefined;
    const at = stone ?? { x: roll(nodesW), y: roll(nodesH) };
    placeGroundDrop(sim, STONE, 1, at.x, at.y);
  }
  for (let i = 0; i < layout.huts; i++) hutAt(sim, 1 + roll(nodesW - 2), roll(nodesH - 2));
  const candidates = sim.world.canonicalQuery(Position);
  for (const e of candidates) {
    const player = roll(PLAYERS + 1);
    if (player < PLAYERS) sim.world.add(e, Owner, { player });
  }
  const ctx = ctxOf(sim);
  const index = new InteractionCellIndex(sim.world, ctx, terrain, candidates);
  return { sim, terrain, ctx, candidates, roll, index };
}

function boxGate(
  minX: number,
  maxX: number,
  minY: number,
  maxY: number,
  xOf: (n: NodeId) => number,
  yOf: (n: NodeId) => number,
): SpatialGate {
  return {
    bounds: { minX, maxX, minY, maxY },
    allowsNode: (n) => xOf(n) >= minX && xOf(n) <= maxX && yOf(n) >= minY && yOf(n) <= maxY,
  };
}

/**
 * A made-up walk from `from`: a node's length is its hex distance, the least a walk can take, plus a
 * detour drawn from the node, and some nodes and every node past {@link WALK_MAX_STEPS} are left
 * unreached. Scattered lengths, so a search that prunes by distance where the walk decides picks another
 * winner than the linear scan. A length past the asked cap is not told, as the real walk's is not.
 */
function madeUpWalk(from: NodeId, xOf: (n: NodeId) => number, yOf: (n: NodeId) => number): WalkLengths {
  return {
    from,
    maxSteps: WALK_MAX_STEPS,
    stepsTo: (n, within = WALK_MAX_STEPS) => {
      if (n % WALK_UNREACHED_ONE_IN === 0) return NO_WALK;
      const direct = hexDistanceBetween(xOf(from), yOf(from), xOf(n), yOf(n));
      const steps = direct + ((n * 7919) % WALK_DETOUR_SPAN);
      return steps > Math.min(within, WALK_MAX_STEPS) ? NO_WALK : steps;
    },
  };
}

/** The linear scan every index query must match, over `candidates` in ascending id. */
function linearWinner(
  sim: Simulation,
  candidates: readonly Entity[],
  here: NodeId,
  accept: (e: Entity) => Qualified<number> | null,
  gate: SpatialGate | undefined,
  avoid: ((cell: NodeId) => boolean) | undefined,
  onSide: ((e: Entity) => boolean) | undefined,
  rank: RankFrom = here,
) {
  const terrain = terrainOf(sim);
  return nearestByCell(
    terrain,
    candidates,
    rank,
    (e) => {
      const hit = accept(e);
      if (hit === null) return null;
      const cell = interactionCell(sim.world, ctxOf(sim), terrain, e, here);
      if (gate !== undefined && !gate.allowsNode(cell)) return null;
      if (avoid !== undefined && cell !== here && avoid(cell)) return null;
      return { cell, payload: hit.payload };
    },
    onSide,
  );
}

/** Random queries: sparse acceptance so some searches run past the ring cap into the block search, and
 *  an optional box gate, cell veto and owner side, each also ranked from a random origin. */
function checkQueries(
  sim: Simulation,
  index: InteractionCellIndex,
  candidates: readonly Entity[],
  roll: (n: number) => number,
  queries = QUERIES,
): void {
  const terrain = terrainOf(sim);
  const xOf = (n: NodeId) => terrain.xOf(n);
  const yOf = (n: NodeId) => terrain.yOf(n);
  const nodesW = terrain.width;
  const nodesH = terrain.height;
  for (let q = 0; q < queries; q++) {
    const here = terrain.nodeAt(roll(nodesW), roll(nodesH));
    const keep = [1, 2, 7, 40][roll(4)] ?? 1;
    const salt = roll(1000);
    const accept = (e: Entity): Qualified<number> | null =>
      (e * 31 + salt) % keep === 0 ? { payload: e } : null;
    let gate: SpatialGate | undefined;
    if (roll(3) === 0) {
      const x = roll(nodesW);
      const y = roll(nodesH);
      // Half the boxes span past the ring cap, so the block search runs under a gate too.
      const [w, h] = roll(2) === 0 ? [30, 20] : [90, 60];
      gate = boxGate(x - roll(w), x + roll(w), y - roll(h), y + roll(h), xOf, yOf);
    }
    const avoidCell = roll(2) === 0 ? terrain.nodeAt(roll(nodesW), roll(nodesH)) : undefined;
    const avoid = avoidCell === undefined ? undefined : (cell: NodeId) => (cell & 3) === (avoidCell & 3);
    const onSide = roll(2) === 0 ? sameSideAs(sim.world, roll(PLAYERS)) : undefined;

    const expected = linearWinner(sim, candidates, here, accept, gate, avoid, onSide);
    expect(index.nearest(here, here, accept, gate, avoid, onSide), `query ${q}`).toEqual(expected);
    const field = candidates
      .filter((e) => (onSide === undefined || onSide(e)) && accept(e) !== null)
      .sort((a, b) => a - b);
    expect(
      index.nearestAmong(field, field.length, here, here, accept, gate, avoid),
      `narrowed query ${q}`,
    ).toEqual(expected);
    const rank = terrain.nodeAt(roll(nodesW), roll(nodesH));
    expect(index.nearest(here, rank, accept, gate, avoid, onSide), `ranked query ${q}`).toEqual(
      linearWinner(sim, candidates, here, accept, gate, avoid, onSide, rank),
    );
    const loose = candidates.filter((e) => !sim.world.has(e, Building));
    expect(index.nearestLoose(here, here, accept, gate, avoid, onSide), `loose query ${q}`).toEqual(
      linearWinner(sim, loose, here, accept, gate, avoid, onSide),
    );
    const doors = candidates.filter((e) => sim.world.has(e, Building));
    expect(index.nearestDoor(here, here, accept, gate, avoid, onSide), `door query ${q}`).toEqual(
      linearWinner(sim, doors, here, accept, gate, avoid, onSide),
    );

    if (q % WALK_QUERY_EVERY !== 0) continue;
    // Ranked by a walk from the seeker's own node, then by one from another node.
    for (const walk of [madeUpWalk(here, xOf, yOf), madeUpWalk(rank, xOf, yOf)]) {
      const byWalk = (list: readonly Entity[]) =>
        linearWinner(sim, list, here, accept, gate, avoid, onSide, walk);
      expect(index.nearest(here, walk, accept, gate, avoid, onSide), `walk query ${q}`).toEqual(
        byWalk(candidates),
      );
      expect(
        index.nearestAmong(field, field.length, here, walk, accept, gate, avoid),
        `narrowed walk query ${q}`,
      ).toEqual(byWalk(candidates));
      expect(index.nearestLoose(here, walk, accept, gate, avoid, onSide), `loose walk query ${q}`).toEqual(
        byWalk(loose),
      );
      expect(index.nearestDoor(here, walk, accept, gate, avoid, onSide), `door walk query ${q}`).toEqual(
        byWalk(doors),
      );
      expect(
        index.rankedAmong(field, field.length, here, walk, accept, gate, avoid)[0] ?? null,
        `ranked walk query ${q}`,
      ).toEqual(byWalk(candidates));
    }
  }
}

describe('InteractionCellIndex', () => {
  it.each([1])('picks the linear scan winner for loose and door candidates alike (seed %i)', (seed) => {
    const { sim, candidates, roll, index } = world(seed);
    checkQueries(sim, index, candidates, roll);
  });

  it.each([7])('picks the linear scan winner across many search blocks (seed %i)', (seed) => {
    const { sim, candidates, roll, index } = world(seed, WIDE);
    checkQueries(sim, index, candidates, roll);
  });

  it.each([9])('finds a lone candidate just past the ring cap (seed %i)', (seed) => {
    const { sim, terrain, candidates, roll, index } = world(seed, WIDE);
    for (let q = 0; q < QUERIES; q++) {
      const target = candidates[roll(candidates.length)] as Entity;
      const cell = interactionCell(sim.world, ctxOf(sim), terrain, target, terrain.nodeAt(0, 0));
      // Offsets straddling the cap, so a search that drops the nodes right past it misses the target.
      const offset = RING_CAP_PROBE_MIN + roll(RING_CAP_PROBE_SPAN);
      const dx = roll(offset + 1);
      const sx = roll(2) === 0 ? 1 : -1;
      const sy = roll(2) === 0 ? 1 : -1;
      const x = terrain.xOf(cell) + sx * dx;
      const y = terrain.yOf(cell) + sy * (offset - dx);
      if (!terrain.inBounds(x, y)) continue;
      const here = terrain.nodeAt(x, y);
      const accept = (e: Entity): Qualified<number> | null => (e === target ? { payload: e } : null);
      expect(index.nearest(here, here, accept), `query ${q}`).toEqual(
        linearWinner(sim, candidates, here, accept, undefined, undefined, undefined),
      );
    }
  });
});
