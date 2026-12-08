import { parseContentSet } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { Building, Stockpile, UnderConstruction } from '../../src/components/index.js';
import { CORE_INVARIANTS, checkInvariants, ONE, Simulation } from '../../src/index.js';
import { constructionSystem } from '../../src/systems/index.js';
import { withLooks } from '../fixtures/content/looks.js';
import { TEST_MANIFEST } from '../fixtures/content.js';
import { ctxOf, placeBuiltHome, STONE, VIKING } from '../systems/economy/construction/system/support.js';

/** `home_level_00`..`home_level_05`: one tier past the base game's longest chain. */
const TIERS = 6;
const tierType = (level: number): number => 10 + level;

function sixTierContent() {
  return parseContentSet(
    withLooks({
      manifest: TEST_MANIFEST,
      tribes: [{ typeId: VIKING, id: 'viking', kind: 'civilization' }],
      goods: [
        { typeId: 0, id: 'none' },
        { typeId: STONE, id: 'stone' },
      ],
      jobs: [{ typeId: 0, id: 'idle' }],
      buildings: Array.from({ length: TIERS }, (_, level) => ({
        typeId: tierType(level),
        id: `home_level_0${level}`,
        kind: 'home',
        homeSize: level + 1,
        construction: [{ goodType: STONE, amount: 1 }],
        ...(level < TIERS - 1 ? { upgradeTarget: tierType(level + 1) } : {}),
      })),
    }),
  );
}

describe('the building invariant', () => {
  it('takes a home upgraded onto a tier past level 4 when content chains one', () => {
    const sim = new Simulation({ seed: 1, content: sixTierContent() });
    const home = placeBuiltHome(sim, tierType(4), 4);
    sim.enqueueSetup({ kind: 'upgradeBuilding', building: home });
    sim.step();
    sim.world.mut(home, Stockpile).amounts.set(STONE, 1);
    sim.world.mut(home, UnderConstruction).labor = ONE;
    constructionSystem(sim.world, ctxOf(sim));
    expect(sim.world.get(home, Building)).toMatchObject({ buildingType: tierType(5), level: 5 });
    expect(checkInvariants(sim.world, sim.content, CORE_INVARIANTS)).toEqual([]);
  });

  it('reports a level outside the range its type and look draw', () => {
    const sim = new Simulation({ seed: 1, content: sixTierContent() });
    const tooHigh = placeBuiltHome(sim, tierType(5), 6);
    const negative = placeBuiltHome(sim, tierType(0), -1);
    const fractional = placeBuiltHome(sim, tierType(1), 1.5);
    expect(checkInvariants(sim.world, sim.content, CORE_INVARIANTS)).toEqual([
      `entity ${tooHigh}: look ${sim.world.get(tooHigh, Building).look} draws no stage at level 6`,
      `entity ${negative}: level out of range (-1)`,
      `entity ${fractional}: level out of range (1.5)`,
    ]);
  });
});
