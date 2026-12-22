import { describe, expect, it } from 'vitest';
import type { Entity } from '../../../../src/ecs/world.js';
import type { Simulation } from '../../../../src/index.js';
import { StoreSinks } from '../../../../src/systems/settlers/targets/stores/sinks.js';
import { ctxOf } from '../../economy/production/producer-supply/support.js';
import {
  farmAt,
  HEADQUARTERS as LIVESTOCK_HEADQUARTERS,
  livestockSim,
  WOOL,
} from '../../livestock/support.js';

const ORDINARY = false;

function sinksOf(sim: Simulation, goodType: number, excludeProducers = ORDINARY): Entity[] {
  return [...StoreSinks.of(sim.world, ctxOf(sim)).sinks(goodType, excludeProducers)].sort((a, b) => a - b);
}

describe('StoreSinks - the per-good delivery sink ledger kept across ticks', () => {
  it("never takes back a ware a workplace makes outside its recipes, the animal farm's slaughter wool", () => {
    const sim = livestockSim();
    farmAt(sim, 20, 20, { owner: 0 });
    const hq = farmAt(sim, 4, 4, { owner: 0, buildingType: LIVESTOCK_HEADQUARTERS });

    expect(sinksOf(sim, WOOL)).toEqual([hq]);
  });
});
