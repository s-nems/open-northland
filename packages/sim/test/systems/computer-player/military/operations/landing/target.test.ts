import { HOUSE_BEHAVIOUR } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { setHouseBehaviour } from '../../../../../../src/components/index.js';
import {
  believedLand,
  landingObjective,
  underFire,
} from '../../../../../../src/systems/computer-player/military/operations/landing/target.js';
import { ctxOf } from '../../../../../fixtures/context.js';
import { FOE, placeBuilt, planSim, SEAT, STOCK_TYPE, seatRow } from '../../../../../fixtures/map-ai-seat.js';
import { grassNodeMap } from '../../../../../fixtures/terrain.js';

const TOWER_TYPE = 15;
const SHORE = { hx: 10, hy: 10 };
const TOWER_AT = { x: 30, y: 30 };
const STORE_AT = { x: 100, y: 100 };

describe('what landed men strike', () => {
  it('passes over a tower a map script made indestructible, whose fire they still keep clear of', () => {
    const sim = planSim(grassNodeMap(128, 128), seatRow([]));
    const tower = placeBuilt(sim, TOWER_TYPE, TOWER_AT, FOE);
    const store = placeBuilt(sim, STOCK_TYPE, STORE_AT, FOE);
    const ctx = ctxOf(sim);
    const { terrain } = ctx;
    if (terrain === undefined) throw new Error('setup: no terrain');
    const land = terrain.componentOf(terrain.nodeAt(SHORE.hx, SHORE.hy));
    const strikes = (storm: boolean) => {
      const believed = believedLand({ world: sim.world, ctx, terrain, seat: SEAT }, land);
      expect(underFire(believed.sources, { hx: TOWER_AT.x, hy: TOWER_AT.y })).toBe(true);
      return landingObjective(ctx, believed, SHORE, storm)?.entity;
    };
    expect(strikes(true)).toBe(tower);
    setHouseBehaviour(sim.world, tower, HOUSE_BEHAVIOUR.INDESTRUCTIBLE, true);
    expect(strikes(true)).toBe(store);
    setHouseBehaviour(sim.world, store, HOUSE_BEHAVIOUR.INDESTRUCTIBLE, true);
    expect(strikes(true)).toBeUndefined();
  });
});
