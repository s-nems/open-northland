import { describe, expect, it } from 'vitest';
import { BuildMode, Settler, Stockpile } from '../../../../src/components/index.js';
import type { PlayerCommand } from '../../../../src/core/commands/index.js';
import type { Entity } from '../../../../src/ecs/world.js';
import type { Simulation } from '../../../../src/index.js';
import { spotAcceptor } from '../../../../src/systems/ai-shared/building-spot.js';
import { COMPUTER_DECISION_INTERVAL_TICKS } from '../../../../src/systems/ai-shared/cadence.js';
import {
  enemyFire,
  ROAD_SITES_PER_DECISION,
  roadBuildModule,
} from '../../../../src/systems/computer-player/index.js';
import { ROADS_PAST_SETTLERS } from '../../../../src/systems/computer-player/road-build.js';
import { createSignpost } from '../../../../src/systems/index.js';
import { layRoad, roadNodeCount, roadNodes } from '../../../../src/systems/roads/index.js';
import { roadSitesByNode } from '../../../../src/systems/roads/site-index.js';
import { aiContent } from '../../../fixtures/ai-content.js';
import { placing } from '../../../fixtures/buildings.js';
import { colonyWorld } from '../../../fixtures/colony-islands.js';
import {
  BUILDER,
  collectModule,
  ctxOf,
  entityOfBuilding,
  HOME_TYPE,
  HQ_TYPE,
  HQ_X,
  HQ_Y,
  SEAT,
  STONE,
  VIKING,
} from '../support.js';
import {
  apply,
  HOME_X,
  HOME_Y,
  HQ_DOOR,
  paved,
  paveSites,
  roadSim,
  sitesOf,
  spawnBabies,
  terrainOf,
} from './road-support.js';

/** Nodes between two hand-placed sites in a row, so no site's finish paves another. */
const SITE_SPACING = 3;
/** Game ticks the laying run lasts: enough for the crew to fetch the HQ's stone and pave the route. */
const LAYING_RUN_TICKS = 6000;
/** What the fixture HQ holds of stone once filled. */
const HQ_STONE_CAPACITY = 150;
/** Builders the crew cases give the seat. */
const CREW_CASE_BUILDERS = 6;
/** Road sites on the east island of the colony fixture, and where its home builders stand on the west. */
const ISLAND_SITES = [
  { x: 176, y: 100 },
  { x: 182, y: 100 },
];
const HOME_BUILDERS = [
  { x: 20, y: 80 },
  { x: 24, y: 80 },
];

const roadsters = (sim: Simulation): Entity[] =>
  [...sim.world.query(Settler, BuildMode)].filter((e) => sim.world.get(e, BuildMode).kind === 'roads');

/** A node on the straight line between the home and the HQ door, clear of both bodies. */
const MIDWAY = { x: HQ_X - 8, y: HQ_Y + 2 };
/** Decisions a route between the home and the HQ takes to place whole, a site cap's worth apiece. */
const ROUTE_DECISIONS = 4;
/** How far from either end of the road the cut falls, in nodes, so both sides keep a stretch of road. */
const CUT_MARGIN_NODES = 4;

/** Run the road module decision after decision, applying each, until it places nothing more. Returns
 *  every command it placed. */
function placeWholeRoute(sim: Simulation): PlayerCommand[] {
  const placed: PlayerCommand[] = [];
  for (let i = 0; i < ROUTE_DECISIONS; i++) {
    const commands = roadBuildModule.run(sim.world, ctxOf(sim, sim.tick), SEAT);
    if (commands.length === 0) break;
    placed.push(...commands);
    apply(sim, commands);
  }
  return placed;
}

describe('road build module (roadBuild)', () => {
  it(`routes a built home to the base with road sites once the seat counts more than ${ROADS_PAST_SETTLERS} settlers`, () => {
    const sim = roadSim(1, 0, aiContent(), ROADS_PAST_SETTLERS);
    expect(roadBuildModule.run(sim.world, ctxOf(sim, sim.tick), SEAT)).toEqual([]);

    spawnBabies(sim, 1);
    sim.step();
    const placed = roadBuildModule.run(sim.world, ctxOf(sim, sim.tick), SEAT);
    expect(placed.length).toBeGreaterThan(0);
    expect(placed.length).toBeLessThanOrEqual(ROAD_SITES_PER_DECISION);
    for (const c of placed) {
      if (c.kind !== 'placeRoadSite') throw new Error(`unexpected ${c.kind}`);
      expect(c.owner).toBe(SEAT);
      // Between the home and the HQ's door, which stands below its body.
      expect(c.x).toBeGreaterThanOrEqual(HOME_X);
      expect(c.x).toBeLessThanOrEqual(HQ_X);
    }
    apply(sim, placed);
    expect(sitesOf(sim)).toBe(placed.length);

    // The next decisions carry the route on, never over a node already a site.
    const next = roadBuildModule.run(
      sim.world,
      ctxOf(sim, sim.tick + COMPUTER_DECISION_INTERVAL_TICKS),
      SEAT,
    );
    const taken = new Set(placed.map((c) => (c.kind === 'placeRoadSite' ? `${c.x},${c.y}` : '')));
    for (const c of next) {
      if (c.kind === 'placeRoadSite') expect(taken.has(`${c.x},${c.y}`)).toBe(false);
    }
  });

  it('places a route node by node from the home to the base, around ground a road may not take', () => {
    const sim = roadSim(1, 0);
    const terrain = terrainOf(sim);
    // A signpost stands on the straight way: walkers cross its node, a road site may not.
    createSignpost(sim.world, terrain, terrain.nodeAt(MIDWAY.x, MIDWAY.y), SEAT);
    const placed = placeWholeRoute(sim);
    // The probe took every node the route named: none is left a gap.
    expect(sitesOf(sim)).toBe(placed.length);
    expect(paved(sim, { x: HOME_X, y: HOME_Y }, HQ_DOOR)).toBe(true);
    expect(roadSitesByNode(sim.world, terrain).has(terrain.nodeAt(MIDWAY.x, MIDWAY.y))).toBe(false);
  });

  it('re-routes around a building that cut its road, joining the road on both sides', () => {
    const sim = roadSim(1, 0);
    const first = placeWholeRoute(sim);
    paveSites(sim);
    const terrain = terrainOf(sim);
    expect(paved(sim, { x: HOME_X, y: HOME_Y }, HQ_DOOR)).toBe(true);
    // Another seat's headquarters goes up on the road midway, its body over the road. Its walls stand
    // on even rows only, so its anchor goes on an even-row road node.
    const middle = [...roadNodes(sim.world)].find((n) => {
      const x = terrain.xOf(n);
      return x > HOME_X + CUT_MARGIN_NODES && x < HQ_X - CUT_MARGIN_NODES && terrain.yOf(n) % 2 === 0;
    });
    if (middle === undefined) throw new Error('setup: no road midway');
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, HQ_TYPE, VIKING),
      x: terrain.xOf(middle),
      y: terrain.yOf(middle),
      owner: SEAT + 1,
    });
    sim.step();
    expect(paved(sim, { x: HOME_X, y: HOME_Y }, HQ_DOOR)).toBe(false);

    const detour = placeWholeRoute(sim);
    expect(detour.length).toBeGreaterThan(0);
    // A detour off the road it keeps, not a second road beside it.
    expect(detour.length).toBeLessThan(first.length);
    expect(sitesOf(sim)).toBe(detour.length);
    expect(paved(sim, { x: HOME_X, y: HOME_Y }, HQ_DOOR)).toBe(true);
  });

  it('never picks a building spot over a road or a road site', () => {
    const sim = roadSim(1, 0);
    const terrain = terrainOf(sim);
    const accept = () =>
      spotAcceptor(
        sim.world,
        ctxOf(sim, sim.tick),
        terrain,
        SEAT,
        placing(sim.content, HOME_TYPE, VIKING),
      ).around(enemyFire([]), { hx: MIDWAY.x, hy: MIDWAY.y }, 0);
    const road = { x: MIDWAY.x, y: MIDWAY.y };
    const site = { x: MIDWAY.x + SITE_SPACING, y: MIDWAY.y };
    expect(accept()(road.x, road.y)).toBe(true);
    expect(accept()(site.x, site.y)).toBe(true);
    layRoad(sim.world, terrain, [terrain.nodeAt(road.x, road.y)]);
    apply(sim, [{ kind: 'placeRoadSite', x: site.x, y: site.y, tribe: VIKING, owner: SEAT }]);
    expect(accept()(road.x, road.y)).toBe(false);
    expect(accept()(site.x, site.y)).toBe(false);
  });

  it('never sends a home builder on a road run that starts across the water', () => {
    const sim = colonyWorld();
    for (const at of HOME_BUILDERS)
      sim.enqueueSetup({ kind: 'spawnSettler', jobType: BUILDER, ...at, tribe: VIKING, owner: SEAT });
    for (const at of ISLAND_SITES)
      sim.enqueueSetup({ kind: 'placeRoadSite', ...at, tribe: VIKING, owner: SEAT });
    sim.step();

    const commands = collectModule.run(sim.world, ctxOf(sim, sim.tick), SEAT);

    expect(commands.filter((c) => c.kind === 'assignBuilder')).toEqual([]);
  });

  describe('the seat left to itself', () => {
    /** The road and workforce modules alone, so the run measures roads, not the build order. */
    function layingRun(seed: number): Simulation {
      const sim = roadSim(seed, CREW_CASE_BUILDERS);
      sim.enqueueSetup({
        kind: 'setAiControl',
        player: SEAT,
        enabled: true,
        modules: {
          guideBuild: false,
          homeExpansion: false,
          houseBuild: false,
          houseUpgrade: false,
          military: false,
        },
      });
      sim.run(LAYING_RUN_TICKS);
      return sim;
    }

    it('lays the whole road between the home and the base, then hands its crew back', {
      timeout: 60_000,
    }, () => {
      const sim = layingRun(3);
      const laid = roadNodeCount(sim.world);
      expect(laid).toBeGreaterThan(0);
      expect(sitesOf(sim)).toBe(0);
      expect(roadsters(sim)).toEqual([]);
      // The route is road end to end, so the next decision on it places nothing.
      expect(roadBuildModule.run(sim.world, ctxOf(sim, sim.tick), SEAT)).toEqual([]);
      // A finished site paves its pending neighbours too, so the road took fewer stones than nodes.
      const left = sim.world.get(entityOfBuilding(sim, HQ_TYPE), Stockpile).amounts.get(STONE) ?? 0;
      const spent = HQ_STONE_CAPACITY - left;
      expect(spent).toBeGreaterThan(0);
      expect(spent).toBeLessThan(laid);
    });
  });
});
