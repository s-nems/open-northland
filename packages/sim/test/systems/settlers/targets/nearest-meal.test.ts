import { parseContentSet } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import {
  BerryBush,
  Building,
  CurrentAtomic,
  GroundDrop,
  Owner,
  Position,
  Residence,
  Stockpile,
} from '../../../../src/components/index.js';
import type { Entity } from '../../../../src/ecs/world.js';
import { type NodeId, ONE, positionOfNode, Simulation } from '../../../../src/index.js';
import { HOME_ERRAND_RANGE_NODES } from '../../../../src/systems/family/households.js';
import { atomicSystem, plannerSystem } from '../../../../src/systems/index.js';
import {
  BUSH_AT_HAND_NODES,
  chooseMeal,
  collectTargets,
} from '../../../../src/systems/settlers/targets/index.js';
import { collectSupplyTally } from '../../../../src/systems/stores/index.js';
import { retypeHouse, standingHouse } from '../../../fixtures/buildings.js';
import { withLooks } from '../../../fixtures/content/looks.js';
import { testContent } from '../../../fixtures/content.js';
import { ctxOf, nextTickCtxOf } from '../../../fixtures/context.js';
import { needsSettlerAt } from '../../../fixtures/needs.js';
import { grassNodeMap } from '../../../fixtures/terrain.js';

const FOOD = 3;
const BREAD = 7;
const FISH = 101;
const HOME = 90;
const FOOD_PROCESSOR = 91;
const SOURCES = ['store', 'ground', 'producer', 'bush', 'home'] as const;
type Source = (typeof SOURCES)[number];
/** The search runs from node (2, 6); a source on node (x, 6) lies `x - 2` map points off. */
const EATER_X = 2;
/** A home on this node lies within the home errand range of the eater. */
const HOME_IN_RANGE = EATER_X + HOME_ERRAND_RANGE_NODES;
/** Two spots inside the goods search reach (40 map points without signposts) and past the 10 a bush at
 *  hand may stand. */
const NEAR = 20;
const FAR = 26;
/** Two spots within arm's reach of the eater, the farther on the last point inside it. */
const AT_HAND = EATER_X + 4;
const AT_HAND_FAR = EATER_X + BUSH_AT_HAND_NODES - 1;
/** The first point past arm's reach. */
const PAST_HAND = EATER_X + BUSH_AT_HAND_NODES;
/** Two spots past the goods search reach and the home errand range alike. */
const BEYOND_NEAR = 70;
const BEYOND_FAR = 76;

function fixture() {
  const base = testContent();
  const content = parseContentSet(
    withLooks({
      ...base,
      goods: [...base.goods, { typeId: FISH, id: 'fish', weight: 1 }],
      buildings: [
        ...base.buildings,
        {
          typeId: FOOD_PROCESSOR,
          id: 'food_processor',
          kind: 'workplace',
          stock: [
            { goodType: FOOD, capacity: 5 },
            { goodType: BREAD, capacity: 5 },
          ],
          recipes: [
            { inputs: [{ goodType: FOOD, amount: 1 }], outputs: [{ goodType: BREAD, amount: 1 }], ticks: 20 },
          ],
          produces: [BREAD],
        },
        {
          typeId: HOME,
          id: 'home_small',
          kind: 'home',
          homeSize: 2,
          stock: [{ goodType: FOOD, capacity: 5 }],
        },
      ],
    }),
  );
  const sim = new Simulation({ seed: 7, content, map: grassNodeMap(160, 20) });
  const eater = needsSettlerAt(sim, 1, 3, { hunger: ONE });
  sim.world.add(eater, Owner, { player: 0 });
  const terrain = sim.terrain;
  if (terrain === undefined) throw new Error('fixture terrain missing');
  const add = (kind: Source, x: number): Entity => {
    const e = sim.world.create();
    sim.world.add(e, Position, positionOfNode(x, 6));
    if (kind === 'bush') {
      sim.world.add(e, BerryBush, { stage: 'ripe' });
    } else {
      sim.world.add(e, Owner, { player: 0 });
      const goodType = kind === 'producer' ? BREAD : kind === 'ground' ? FISH : FOOD;
      sim.world.add(e, Stockpile, { amounts: new Map([[goodType, 2]]) });
      if (kind === 'ground') {
        sim.world.add(e, GroundDrop, { goodType });
      } else {
        sim.world.add(e, Building, {
          ...standingHouse(sim.content, kind === 'home' ? HOME : kind === 'producer' ? 21 : 1, 1),
          built: ONE,
          level: 0,
        });
      }
      if (kind === 'home') sim.world.add(eater, Residence, { home: e, since: 0 });
    }
    return e;
  };
  const supply = collectSupplyTally(sim.world);
  const pick = (gate?: Parameters<typeof chooseMeal>[8]) =>
    chooseMeal(
      collectTargets(sim.world, ctxOf(sim), terrain),
      sim.world,
      ctxOf(sim),
      supply,
      terrain,
      terrain.nodeAt(EATER_X, 6),
      terrain.nodeAt(EATER_X, 6),
      eater,
      gate,
    );
  return { sim, eater, terrain, add, pick, supply };
}

function sourceOf(food: ReturnType<typeof chooseMeal>): Entity | undefined {
  return food?.kind === 'bush' ? food.bush : food?.store;
}

describe('the meal choice', () => {
  it.each([
    { near: 'bush', far: 'store' },
    { near: 'store', far: 'ground' },
  ] as const)(
    'ranks stocked food over a bush inside the reach, nearest within a rank: nearer $near, farther $far',
    ({ near, far }) => {
      const { add, pick, sim } = fixture();
      const farther = add(far, FAR); // Create the farther source first: insertion order must not win.
      const closer = add(near, NEAR);
      expect(sourceOf(pick())).toBe(near === 'bush' ? farther : closer);
      expect(sim.world.verifyCaches()).toEqual([]);
    },
  );

  it("eats a bush on the last point within arm's reach before a farther store in reach", () => {
    const { add, pick } = fixture();
    add('store', NEAR);
    const bush = add('bush', AT_HAND_FAR);
    expect(sourceOf(pick())).toBe(bush);
  });

  it("takes a store in reach over a nearer bush on the first point past arm's reach", () => {
    const { add, pick } = fixture();
    add('bush', PAST_HAND);
    const store = add('store', NEAR);
    expect(sourceOf(pick())).toBe(store);
  });

  it.each([
    { near: 'bush', far: 'home' },
    { near: 'home', far: 'store' },
  ] as const)(
    'takes the nearest meal of any kind past the reach, the far home included: nearer $near, farther $far',
    ({ near, far }) => {
      const { add, pick } = fixture();
      add(far, BEYOND_FAR);
      const closer = add(near, BEYOND_NEAR);
      expect(sourceOf(pick())).toBe(closer);
    },
  );

  it.each(['store', 'bush'] as const)('walks home within the errand range before a nearer %s', (kind) => {
    const { add, pick } = fixture();
    add(kind, AT_HAND);
    const home = add('home', HOME_IN_RANGE);
    expect(pick()).toMatchObject({ kind: 'store', store: home, atHome: true });
  });

  it.each(['store', 'bush'] as const)('applies the same walking boundary to %s', (kind) => {
    const { add, pick, terrain } = fixture();
    const source = add(kind, 22);
    const gate = (maxX: number) => ({
      bounds: { minX: 0, maxX, minY: 0, maxY: 19 },
      allowsNode: (cell: NodeId) => terrain.xOf(cell) <= maxX,
    });
    expect(sourceOf(pick(gate(22)))).toBe(source);
    expect(pick(gate(21))).toBeNull();
  });

  it('reads ownership, fruit ripeness and restocking live after the index was built', () => {
    const { sim, add, pick } = fixture();
    const store = add('store', 6);
    const bush = add('bush', 12);
    expect(sourceOf(pick())).toBe(store);
    sim.world.mut(store, Owner).player = 1;
    expect(sourceOf(pick())).toBe(bush);
    sim.world.mut(bush, BerryBush).stage = 'bare';
    expect(pick()).toBeNull();
    sim.world.mut(bush, BerryBush).stage = 'ripe';
    expect(sourceOf(pick())).toBe(bush);
    sim.world.mut(store, Owner).player = 0;
    sim.world.mut(store, Stockpile).amounts.set(FOOD, 0);
    expect(sourceOf(pick())).toBe(bush);
    sim.world.mut(store, Stockpile).amounts.set(FOOD, 1);
    expect(sourceOf(pick())).toBe(store);
  });

  it('skips an exhausted or fully claimed store but admits a remaining portion', () => {
    const { sim, add, pick, supply } = fixture();
    const source = add('store', 6);
    const bush = add('bush', 12);
    const other = needsSettlerAt(sim, 2, 3, { hunger: ONE });
    supply.stampPickupClaim(other, { source, goodType: FOOD, amount: 1 });
    expect(sourceOf(pick())).toBe(source);
    supply.stampPickupClaim(other, { source, goodType: FOOD, amount: 2 });
    expect(sourceOf(pick())).toBe(bush);
    sim.world.mut(source, Stockpile).amounts.set(FOOD, 0);
    supply.releasePickupClaim(other);
    expect(sourceOf(pick())).toBe(bush);
  });

  it('leaves production ingredients untouched and eats only the finished food at a workshop', () => {
    const { sim, eater, add, pick } = fixture();
    const workshop = add('producer', 3); // The eater's half-cell on this odd visual row.
    retypeHouse(sim.content, sim.world.mut(workshop, Building), FOOD_PROCESSOR);
    sim.world.mut(workshop, Stockpile).amounts.set(FOOD, 3);
    const bush = add('bush', 8);

    expect(pick()).toMatchObject({ kind: 'store', store: workshop, goodType: BREAD });
    plannerSystem(sim.world, ctxOf(sim));
    expect(sim.world.get(eater, CurrentAtomic).effect).toEqual({
      kind: 'eat',
      from: workshop,
      goodType: BREAD,
    });
    // Run the meal alone: production is allowed to consume its own ingredient independently.
    for (let tick = 0; tick < 5; tick++) atomicSystem(sim.world, nextTickCtxOf(sim));
    expect(sim.world.get(bush, BerryBush).stage).toBe('ripe');
    expect(sim.world.get(workshop, Stockpile).amounts.get(BREAD)).toBe(1);
    expect(sim.world.get(workshop, Stockpile).amounts.get(FOOD)).toBe(3);
    sim.world.mut(workshop, Stockpile).amounts.set(BREAD, 0);
    expect(sourceOf(pick())).toBe(bush);
    expect(sim.checkInvariants()).toEqual([]);
  });
});
