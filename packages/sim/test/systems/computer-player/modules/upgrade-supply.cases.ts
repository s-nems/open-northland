import { type ContentSet, parseContentSet } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { Stockpile } from '../../../../src/components/index.js';
import type { Command } from '../../../../src/core/commands/index.js';
import type { Simulation } from '../../../../src/index.js';
import { buildOrderModule } from '../../../../src/systems/computer-player/index.js';
import { aiContent } from '../../../fixtures/ai-content.js';
import { placing } from '../../../fixtures/buildings.js';
import { withLooks } from '../../../fixtures/content/looks.js';
import { aiSim, ctxOf, entityOfBuilding, HQ_TYPE, oneLine, placeHq, SEAT, VIKING } from '../support.js';

/** The build order's material gates: an upgrade that would idle the only maker of its own bill goods or
 *  of its output, and the brewery's second well. */

const BRICK = 50;
const PILLAR = 51;
const POTTERY = 50;
const POTTERY_UPGRADED = 51;
const MASON_HUT = 52;
const MASON_HUT_UPGRADED = 53;
const POTTERY_TOP = 54;
/** The upgraded tiers' bills, shaped like the real ones: each needs the other's good as well as its own. */
const POTTERY_BILL = { bricks: 2, pillars: 2 };
const MASON_BILL = { bricks: 2, pillars: 1 };
const POTTERY_TOP_BRICKS = 3;

function workshop(typeId: number, id: string, output: number, upgradeTarget?: number) {
  return {
    typeId,
    id,
    kind: 'workplace' as const,
    recipes: [{ inputs: [], outputs: [{ goodType: output, amount: 1 }] }],
    stock: [{ goodType: output, capacity: 10 }],
    construction: [{ goodType: 1, amount: 1 }],
    ...(upgradeTarget === undefined ? {} : { upgradeTarget }),
  };
}

/** The AI content with a pottery and a mason hut that each make one good and upgrade into a tier
 *  billing both; the pottery has a third tier billing bricks alone. */
function materialsContent(): ContentSet {
  const base = aiContent();
  return parseContentSet(
    withLooks({
      ...base,
      goods: [...base.goods, { typeId: BRICK, id: 'brick' }, { typeId: PILLAR, id: 'pillar' }],
      buildings: [
        ...base.buildings,
        workshop(POTTERY, 'work_pottery_00', BRICK, POTTERY_UPGRADED),
        {
          ...workshop(POTTERY_UPGRADED, 'work_pottery_01', BRICK, POTTERY_TOP),
          construction: [
            { goodType: BRICK, amount: POTTERY_BILL.bricks },
            { goodType: PILLAR, amount: POTTERY_BILL.pillars },
          ],
        },
        {
          ...workshop(POTTERY_TOP, 'work_pottery_03', BRICK),
          construction: [{ goodType: BRICK, amount: POTTERY_TOP_BRICKS }],
        },
        workshop(MASON_HUT, 'work_mason_hut_00', PILLAR, MASON_HUT_UPGRADED),
        {
          ...workshop(MASON_HUT_UPGRADED, 'work_mason_hut_01', PILLAR),
          construction: [
            { goodType: BRICK, amount: MASON_BILL.bricks },
            { goodType: PILLAR, amount: MASON_BILL.pillars },
          ],
        },
      ],
    }),
  );
}

const UPGRADES = buildOrderModule(
  oneLine([
    { kind: 'upgrade', building: 'work_pottery_01', count: 1 },
    { kind: 'upgrade', building: 'work_mason_hut_01', count: 1 },
  ]),
);

function workshopsSeat(): { sim: Simulation; content: ContentSet; next: () => Command | undefined } {
  const content = materialsContent();
  const sim = aiSim(1, content);
  placeHq(sim);
  for (const [buildingType, x] of [
    [POTTERY, 40],
    [MASON_HUT, 50],
  ] as const) {
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, buildingType, VIKING),
      x,
      y: 16,
      owner: SEAT,
    });
  }
  sim.step();
  return { sim, content, next: () => [...UPGRADES.run(sim.world, { ...ctxOf(sim), content }, SEAT)][0] };
}

function store(sim: Simulation, goodType: number, amount: number): void {
  const hq = sim.world.mut(entityOfBuilding(sim, HQ_TYPE), Stockpile);
  hq.amounts.set(goodType, (hq.amounts.get(goodType) ?? 0) + amount);
}

describe('build order - material gates', () => {
  it('holds a pottery upgrade until the bricks it can no longer make are in store', () => {
    const { sim, next } = workshopsSeat();
    // The stone blocks come from the working mason hut, so only the bricks are waited for.
    expect(next()).toBeUndefined();
    store(sim, BRICK, POTTERY_BILL.bricks);
    expect(next()).toEqual({
      kind: 'upgradeBuilding',
      building: entityOfBuilding(sim, POTTERY),
      target: POTTERY_UPGRADED,
    });
  });

  it('counts the bricks a site already holds as spoken for, not as stock the pottery can spend', () => {
    const { sim, next } = workshopsSeat();
    const hut = entityOfBuilding(sim, MASON_HUT);
    sim.enqueueSetup({ kind: 'upgradeBuilding', building: hut });
    sim.step();
    // The hut's site already holds its bricks and still waits on a pillar the stock covers.
    sim.world.mut(hut, Stockpile).amounts.set(BRICK, MASON_BILL.bricks);
    store(sim, PILLAR, MASON_BILL.pillars + POTTERY_BILL.pillars);
    // Seat stock reads the site's two bricks as well, yet only these are free for the pottery's bill.
    store(sim, BRICK, POTTERY_BILL.bricks - 1);
    expect(next()).toBeUndefined();
    store(sim, BRICK, 1);
    expect(next()).toEqual({
      kind: 'upgradeBuilding',
      building: entityOfBuilding(sim, POTTERY),
      target: POTTERY_UPGRADED,
    });
  });

  describe('an upgrade starved of its own product', () => {
    /** The pottery upgrading with its pillars in hand, the bricks it went for gone from store. */
    function starvedPottery() {
      const seat = workshopsSeat();
      const { sim, next } = seat;
      store(sim, BRICK, POTTERY_BILL.bricks);
      const upgrade = next();
      if (upgrade === undefined) throw new Error('expected the pottery upgrade');
      sim.enqueueSetup(upgrade);
      sim.step();
      const pottery = entityOfBuilding(sim, POTTERY);
      sim.world.mut(pottery, Stockpile).amounts.set(PILLAR, POTTERY_BILL.pillars);
      // Another site took the stored bricks.
      sim.world.mut(entityOfBuilding(sim, HQ_TYPE), Stockpile).amounts.delete(BRICK);
      return { ...seat, pottery };
    }

    it('calls the upgrade off once the bricks it lacks are nowhere left', () => {
      const { sim, next, pottery } = starvedPottery();
      expect(next()).toEqual({ kind: 'cancelUpgrade', building: pottery });
      store(sim, BRICK, POTTERY_BILL.bricks);
      expect(next()?.kind).not.toBe('cancelUpgrade');
    });
  });

  it('keeps one maker of a good working while another upgrades', () => {
    const content = materialsContent();
    const sim = aiSim(1, content);
    placeHq(sim);
    for (const x of [40, 50]) {
      sim.enqueueSetup({
        kind: 'placeBuilding',
        ...placing(sim.content, POTTERY, VIKING),
        x,
        y: 16,
        owner: SEAT,
      });
    }
    sim.step();
    store(sim, BRICK, 2 * POTTERY_BILL.bricks);
    store(sim, PILLAR, 2 * POTTERY_BILL.pillars);
    const both = buildOrderModule(oneLine([{ kind: 'upgrade', building: 'work_pottery_01', count: 2 }]));
    const next = () => [...both.run(sim.world, { ...ctxOf(sim), content }, SEAT)][0];
    const first = next();
    if (first?.kind !== 'upgradeBuilding') throw new Error('expected the first pottery upgrade');
    sim.enqueueSetup(first);
    sim.step();
    expect(next()).toBeUndefined();
  });
});
