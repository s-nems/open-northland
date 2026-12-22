import { describe, expect, it } from 'vitest';
import { Stockpile } from '../../../src/components/index.js';
import { BREEDING_PAIR } from '../../../src/systems/economy/production.js';
import { freeStockOf, herdOf } from '../../../src/systems/livestock/index.js';
import { breederAt, cowAt, farmAt, livestockSim, MEAT, WATER, WHEAT } from './support.js';

describe('the herd indexes', () => {
  it('stays coherent through live breeder cycles: adoption, release, births and slaughter', () => {
    const sim = livestockSim();
    const world = sim.world;
    const farm = farmAt(sim, 20, 20, {
      owner: 0,
      stock: [
        [WATER, 10],
        [WHEAT, 10],
      ],
    });
    breederAt(sim, 20, 20, farm);
    breederAt(sim, 20, 21, farm);
    cowAt(sim, 23, 20, { owner: 0 }); // a stray to adopt
    // A farm employing no breeder, which lets its herd go to the farm that has one.
    const neighbour = farmAt(sim, 8, 8, { owner: 0 });
    for (let i = 0; i < 3; i++) cowAt(sim, 10 + i, 8, { owner: 0, farm: neighbour });
    // A farm past the pair, so its breeder slaughters.
    const abattoir = farmAt(sim, 40, 40, { owner: 0 });
    breederAt(sim, 40, 40, abattoir);
    const doomed = [0, 1, 2].map((i) => cowAt(sim, 42 + i, 40, { owner: 0, farm: abattoir }));
    herdOf(world, farm);
    freeStockOf(world, 0);

    for (let i = 0; i < 400; i++) {
      sim.step();
      expect(world.verifyCaches()).toEqual([]);
    }
    // Adopted to a pair, then bred past it; the abattoir killed one of its three.
    expect(herdOf(world, farm).length).toBeGreaterThan(BREEDING_PAIR);
    expect(herdOf(world, neighbour)).toHaveLength(0);
    expect(doomed.filter((cow) => world.isAlive(cow))).toHaveLength(BREEDING_PAIR);
    expect(world.get(abattoir, Stockpile).amounts.get(MEAT)).toBeGreaterThan(0);
  });
});
