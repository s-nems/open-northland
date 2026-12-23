import { describe, expect, it } from 'vitest';
import { FOG_MODE, Resource } from '../../../../../src/components/index.js';
import { buildingTypeByContentId } from '../../../../../src/systems/ai-shared/content-lookup.js';
import { colonySpot } from '../../../../../src/systems/computer-player/colony/spot.js';
import {
  shoreScore,
  shoreWithStore,
} from '../../../../../src/systems/computer-player/colony/voyage/shore.js';
import { blankColony, colonyWorld, looseColonyEnv } from '../../../../fixtures/colony-islands.js';
import { ctxOf } from '../../../../fixtures/context.js';
import { MUD, VIKING } from '../../support.js';

/** The east island's west shore, and a node in the strait a site's centre could fall on. */
const EAST_SHORE = { hx: 142, hy: 60 };
const IN_THE_STRAIT = { hx: 120, hy: 60 };
const STORE_ID = 'stock_00';

function setup() {
  const sim = colonyWorld();
  const ctx = ctxOf(sim);
  const terrain = ctx.terrain;
  const store = buildingTypeByContentId(ctx.content, STORE_ID);
  if (terrain === undefined || store === undefined) throw new Error('setup');
  const land = terrain.componentOf(terrain.nodeAt(EAST_SHORE.hx, EAST_SHORE.hy));
  const env = looseColonyEnv(sim, blankColony(land));
  return { sim, env, terrain, land, store };
}

/** A deposit on the east island near its shore, in the original's mud-digging atomic. */
const NEAR_EAST_SHORE = { hx: 152, hy: 60 };
const MUD_HARVEST = 32;
const DEPOSIT_UNITS = 10;

describe('a colony spot', () => {
  it('finds land from a centre in the water only within its radius, and picks the shore with room before anyone lands', () => {
    const { env, terrain, land, store } = setup();
    expect(terrain.isWater(terrain.nodeAt(IN_THE_STRAIT.hx, IN_THE_STRAIT.hy))).toBe(true);
    expect(colonySpot(env, land, store, VIKING, IN_THE_STRAIT, 1)).toBeNull();
    expect(shoreWithStore(env, land, [IN_THE_STRAIT, EAST_SHORE])).toEqual(EAST_SHORE);
  });
});

describe("a shore's score", () => {
  it('counts no deposit the seat never saw toward the shore', () => {
    const { sim, env, land } = setup();
    const { hx: x, hy: y } = NEAR_EAST_SHORE;
    sim.enqueueSetup({
      kind: 'placeResource',
      good: MUD,
      x,
      y,
      remaining: DEPOSIT_UNITS,
      harvestAtomic: MUD_HARVEST,
    });
    sim.step();
    const deposit = [...sim.world.query(Resource)].find((e) => sim.world.get(e, Resource).goodType === MUD);
    // Fog of war over a seat that never looked across the strait; no step after, which would reset it.
    const fog = sim.fog;
    if (fog === undefined || deposit === undefined) throw new Error('setup');
    fog.activeMode = FOG_MODE.CLASSIC_FOG_OF_WAR;
    const fogged = { ...env, ctx: { ...env.ctx, fog } };
    const score = () => shoreScore(fogged, land, EAST_SHORE, EAST_SHORE, VIKING);
    const unseen = score();
    sim.world.destroy(deposit);
    expect(score()).toBe(unseen);
  });
});
