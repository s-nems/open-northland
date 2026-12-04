import type { FootprintCell } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import {
  BerryBush,
  Building,
  MoveGoal,
  Owner,
  Palisade,
  PathRequest,
  Position,
  Stockpile,
  setSignpostNavigation,
  UnreachableGoals,
} from '../../../../src/components/index.js';
import type { Entity } from '../../../../src/ecs/world.js';
import { ONE, positionOfNode, type ScriptLandscapeType, Simulation } from '../../../../src/index.js';
import { HEX_NEIGHBOUR_OFFSETS, hexagonRing } from '../../../../src/nav/halfcell.js';
import type { NodeId } from '../../../../src/nav/terrain/index.js';
import { plannerSystem, routeRegions, stampResourceFootprintData } from '../../../../src/systems/index.js';
import { collectTargets } from '../../../../src/systems/settlers/targets/candidates.js';
import { chooseMeal } from '../../../../src/systems/settlers/targets/food.js';
import { collectSupplyTally } from '../../../../src/systems/stores/index.js';
import { standingHouse } from '../../../fixtures/buildings.js';
import { testContent } from '../../../fixtures/content.js';
import { ctxOf } from '../../../fixtures/context.js';
import { needsSettlerAt } from '../../../fixtures/needs.js';
import { grassNodeMap } from '../../../fixtures/terrain.js';

const SEAL_RING = HEX_NEIGHBOUR_OFFSETS;

function setup(walk: readonly FootprintCell[]) {
  const sim = new Simulation({
    seed: 1,
    content: testContent(),
    map: grassNodeMap(30, 20),
  });
  const eater = needsSettlerAt(sim, 1, 3, { hunger: ONE });
  const berry = sim.world.create();
  sim.world.add(berry, Position, positionOfNode(10, 6));
  sim.world.add(berry, BerryBush, { stage: 'ripe' });
  const blocker = sim.world.create();
  sim.world.add(blocker, Position, positionOfNode(10, 6));
  stampResourceFootprintData(sim.world, blocker, {
    walk: walk.map((cell) => ({ ...cell })),
    build: [],
    work: [],
  });
  if (sim.terrain === undefined) throw new Error('terrain missing');
  return { sim, eater, berry, blocker, terrain: sim.terrain };
}

function food(sim: Simulation, eater: Entity, here?: NodeId) {
  const terrain = sim.terrain;
  if (terrain === undefined) throw new Error('terrain missing');
  return chooseMeal(
    collectTargets(sim.world, ctxOf(sim), terrain),
    sim.world,
    ctxOf(sim),
    collectSupplyTally(sim.world),
    terrain,
    here ?? terrain.nodeAt(2, 6),
    here ?? terrain.nodeAt(2, 6),
    eater,
  );
}

describe('forage target reachability', () => {
  it('skips an enclosed food store and selects it after a passage opens', () => {
    const { sim, eater, berry: store, blocker } = setup(SEAL_RING);
    sim.world.remove(store, BerryBush);
    sim.world.add(store, Building, { ...standingHouse(sim.content, 1, 1), built: ONE, level: 0 });
    sim.world.add(store, Stockpile, { amounts: new Map([[3, 5]]) });
    const bush = sim.world.create();
    sim.world.add(bush, Position, positionOfNode(2, 16));
    sim.world.add(bush, BerryBush, { stage: 'ripe' });

    expect(food(sim, eater)).toMatchObject({ kind: 'bush', bush });
    sim.world.destroy(blocker);
    expect(food(sim, eater)).toMatchObject({ kind: 'store', store });
  });

  it.each([{ walk: SEAL_RING }, { walk: [{ dx: 0, dy: 0 }, ...SEAL_RING] }])(
    'skips sealed or covered interaction cells',
    ({ walk }) => {
      const { sim, eater } = setup(walk);
      expect(food(sim, eater)).toBeNull();
    },
  );

  it('admits food after a passage opens', () => {
    const { sim, eater, berry, blocker } = setup(SEAL_RING);
    expect(food(sim, eater)).toBeNull();
    sim.world.destroy(blocker);
    expect(food(sim, eater)).toMatchObject({ kind: 'bush', bush: berry });
  });

  it('admits a bush underfoot inside a sealed pocket', () => {
    const { sim, eater, berry, terrain } = setup(SEAL_RING);
    sim.world.mut(eater, Position).x = positionOfNode(10, 6).x;
    sim.world.mut(eater, Position).y = positionOfNode(10, 6).y;
    expect(food(sim, eater, terrain.nodeAt(10, 6))).toMatchObject({
      kind: 'bush',
      bush: berry,
    });
  });

  it('keeps a live failed-goal veto and admits the bush when it expires', () => {
    const { sim, eater, berry, terrain } = setup([]);
    sim.world.add(eater, UnreachableGoals, {
      entries: [{ cell: terrain.nodeAt(10, 6), until: 1 }],
    });
    expect(food(sim, eater)).toBeNull();
    const ctx = { ...ctxOf(sim), tick: 1 };
    expect(
      chooseMeal(
        collectTargets(sim.world, ctx, terrain),
        sim.world,
        ctx,
        collectSupplyTally(sim.world),
        terrain,
        terrain.nodeAt(2, 6),
        terrain.nodeAt(2, 6),
        eater,
      ),
    ).toMatchObject({ kind: 'bush', bush: berry });
  });
});

const WALL: ScriptLandscapeType = {
  typeId: 691,
  walk: [{ dx: 0, dy: 0 }],
  build: [{ dx: 0, dy: 0 }],
  groups: [],
  wall: {
    maxHitpoints: 100,
    repairPerStrike: 3,
    construction: [{ goodType: 5, amount: 1 }],
  },
};

it.each(['bush', 'store'] as const)(
  'forages farther reachable berries past a sealed palisade around a %s without reporting lost',
  (source) => {
    const map = {
      ...grassNodeMap(30, 20),
      landscapes: { types: [WALL], placements: [] },
    };
    const sim = new Simulation({ seed: 1, content: testContent(), map });
    setSignpostNavigation(sim.world, true);
    const berry = sim.world.create();
    sim.world.add(berry, Position, positionOfNode(10, 6));
    if (source === 'bush') {
      sim.world.add(berry, BerryBush, { stage: 'ripe' });
    } else {
      sim.world.add(berry, Building, { ...standingHouse(sim.content, 1, 1), built: ONE, level: 0 });
      sim.world.add(berry, Stockpile, { amounts: new Map([[3, 5]]) });
      sim.world.add(berry, Owner, { player: 0 });
      // A door the eater can walk to: with every door of its seat walled in it would be cut off.
      const open = sim.world.create();
      sim.world.add(open, Position, positionOfNode(20, 14));
      sim.world.add(open, Building, { ...standingHouse(sim.content, 1, 1), built: ONE, level: 0 });
      sim.world.add(open, Owner, { player: 0 });
    }
    for (const { point } of hexagonRing({ hx: 10, hy: 6 }, 2)) {
      sim.enqueueSetup({
        kind: 'placePalisade',
        gfxIndex: WALL.typeId,
        x: point.hx,
        y: point.hy,
        tribe: 1,
      });
    }
    sim.step();
    expect([...sim.world.query(Palisade)]).toHaveLength(12);
    expect(sim.world.isAlive(berry)).toBe(true);
    const eater = needsSettlerAt(sim, 1, 3, { hunger: ONE });
    sim.world.add(eater, Owner, { player: 0 });
    const farther = sim.world.create();
    sim.world.add(farther, Position, positionOfNode(2, 16));
    sim.world.add(farther, BerryBush, { stage: 'ripe' });
    const terrain = sim.terrain;
    if (terrain === undefined) throw new Error('terrain missing');
    const regions = routeRegions(sim.world, ctxOf(sim), terrain);
    expect(regions.unroutable(terrain.nodeAt(2, 6), terrain.nodeAt(10, 6))).toBe(true);
    expect(regions.unroutable(terrain.nodeAt(2, 6), terrain.nodeAt(2, 16))).toBe(false);
    plannerSystem(sim.world, ctxOf(sim));
    expect(sim.world.get(eater, MoveGoal).cell).toBe(terrain.nodeAt(2, 16));
    let lost = 0;
    let ateFarther = false;
    for (let tick = 0; tick < 300; tick++) {
      sim.step();
      expect(sim.world.tryGet(eater, PathRequest)?.failed).not.toBe(true);
      lost += sim.events
        .current()
        .filter((event) => event.kind === 'settlerLost' && event.entity === eater).length;
      ateFarther ||= sim.world.get(farther, BerryBush).stage === 'bare';
    }
    expect(lost).toBe(0);
    expect(ateFarther).toBe(true);
    expect(sim.checkInvariants()).toEqual([]);
    expect(sim.world.verifyCaches()).toEqual([]);
  },
);
