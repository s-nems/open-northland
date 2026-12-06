import { type ContentSet, parseContentSet } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { PickupClaim, Settler } from '../../../src/components/index.js';
import { Simulation } from '../../../src/index.js';
import { plannerSystem } from '../../../src/systems/index.js';
import { playedClass } from '../../../src/systems/readviews/index.js';
import { takesPost } from '../../../src/systems/stores/index.js';
import { withLooks } from '../../fixtures/content/looks.js';
import { TEST_MANIFEST, testContent } from '../../fixtures/content.js';
import {
  buildingAt,
  CARPENTER,
  ctxOf,
  FOOD_SIMPLE,
  grassMap,
  HEADQUARTERS,
  SAWMILL,
  settlerAt,
} from '../economy/production/producer-supply/support.js';

/** A workshop that runs on food fetches it from a storehouse, never out of a home: a home's food is its
 *  family's. */

/** The fixture's headquarters again, as a home. */
const HOME = 99;
const STRIP_WIDTH = 14;
const HOME_X = 3;
const STORE_X = 10;
const FOOD = 4;

/** The fixture with a home type and a sawmill that saws food instead of wood. */
function foodMillContent(): ContentSet {
  const content = testContent();
  const headquarters = content.buildings.find((type) => type.typeId === HEADQUARTERS);
  if (headquarters === undefined) throw new Error('headquarters not in the fixture');
  return parseContentSet(
    withLooks({
      ...content,
      manifest: TEST_MANIFEST,
      buildings: [
        ...content.buildings.map((type) =>
          type.typeId === SAWMILL
            ? {
                ...type,
                stock: [{ goodType: FOOD_SIMPLE, capacity: 20, input: false }],
                recipes: [{ inputs: [{ goodType: FOOD_SIMPLE, amount: 1 }], outputs: [], ticks: 20 }],
              }
            : type,
        ),
        { ...headquarters, typeId: HOME, id: 'home_level_00', kind: 'home', workers: [] },
      ],
    }),
  );
}

function foodMill(withStore: boolean) {
  const sim = new Simulation({ seed: 1, content: foodMillContent(), map: grassMap(STRIP_WIDTH, 1) });
  const mill = buildingAt(sim, SAWMILL, 0, 0);
  const home = buildingAt(sim, HOME, HOME_X, 0, [[FOOD_SIMPLE, FOOD]]);
  const store = withStore ? buildingAt(sim, HEADQUARTERS, STORE_X, 0, [[FOOD_SIMPLE, FOOD]]) : undefined;
  const worker = settlerAt(sim, 0, 0, CARPENTER, mill);
  plannerSystem(sim.world, ctxOf(sim));
  return { sim, home, store, worker };
}

describe('a fetch out of a home', () => {
  it('passes over the nearer home for the storehouse', () => {
    const { sim, store, worker } = foodMill(true);
    expect(sim.world.get(worker, PickupClaim).source).toBe(store);
  });

  it('takes nothing when only a home holds the food', () => {
    const { sim, worker } = foodMill(false);
    expect(sim.world.has(worker, PickupClaim)).toBe(false);
  });
});

describe("a class's post", () => {
  const SOLDIER = 31;
  const BOWMAN = 40;
  const VIKING_BOW = 92;
  const FRANK = 2;
  const FRANK_BOW = 93;

  /** The fixture with a bow class the Vikings arm with one good and the Franks with another. */
  function bowContent(): ContentSet {
    const base = testContent();
    const bow = (typeId: number, tribeType: number, goodType: number) => ({
      typeId,
      id: `bow_${typeId}`,
      tribeType,
      jobType: BOWMAN,
      goodType,
      minRange: 1,
      maxRange: 2,
    });
    return parseContentSet(
      withLooks({
        ...base,
        goods: [
          ...base.goods,
          { typeId: VIKING_BOW, id: 'bow_short', weight: 0, equip: { category: 'weapon' } },
          { typeId: FRANK_BOW, id: 'bow_frank', weight: 0, equip: { category: 'weapon' } },
        ],
        jobs: [
          ...base.jobs,
          { typeId: BOWMAN, id: 'soldier_bow_short', plays: { profession: SOLDIER, armed: true } },
        ],
        weapons: [...base.weapons, bow(VIKING_BOW, 1, VIKING_BOW), bow(FRANK_BOW, FRANK, FRANK_BOW)],
      }),
    );
  }

  it('takes a man of the class whatever good of it his people arms it with', () => {
    const content = bowContent();
    const sim = new Simulation({ seed: 1, content, map: grassMap(4, 1) });
    sim.enqueueSetup({
      kind: 'spawnSettler',
      jobType: SOLDIER,
      tribe: FRANK,
      x: 0,
      y: 0,
      owner: 0,
      equipment: { weapon: { goodType: FRANK_BOW } },
    });
    sim.run(1);
    const [archer] = sim.world.query(Settler);
    if (archer === undefined) throw new Error('the archer was not made');
    // A tower's archer post names the class by the good of its first row, the Vikings' bow.
    const bowPost = { jobType: SOLDIER, count: 1, weaponGood: VIKING_BOW };
    const armedClass = playedClass(sim.world, content, archer);
    expect(armedClass).toBe(BOWMAN);
    expect(takesPost(content, bowPost, SOLDIER, armedClass)).toBe(true);
    expect(takesPost(content, { jobType: SOLDIER, count: 1 }, SOLDIER, armedClass)).toBe(false);
    expect(takesPost(content, bowPost, SOLDIER, undefined)).toBe(false);
  });
});
