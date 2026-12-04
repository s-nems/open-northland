import { describe, expect, it } from 'vitest';
import {
  BuildMode,
  IdleStand,
  RoadSite,
  Settler,
  SiteAssignment,
  Stockpile,
  setStockAmount,
} from '../../../../src/components/index.js';
import type { PlayerCommand } from '../../../../src/core/commands/index.js';
import type { Entity } from '../../../../src/ecs/world.js';
import type { Simulation } from '../../../../src/index.js';
import { spotAcceptor } from '../../../../src/systems/ai-shared/building-spot.js';
import { COMPUTER_DECISION_INTERVAL_TICKS } from '../../../../src/systems/ai-shared/cadence.js';
import { ownedBuildings } from '../../../../src/systems/ai-shared/seat-roster.js';
import {
  BACKLOG_ROAD_CREW,
  DEFAULT_BUILD_ORDER,
  enemyFire,
  MAX_PENDING_ROAD_SITES,
  ROAD_BACKLOG_SITES,
  ROAD_CREW,
  ROAD_SITES_PER_DECISION,
  roadBuildModule,
  SeatSupply,
  supplyLines,
} from '../../../../src/systems/computer-player/index.js';
import { ROADS_PAST_SETTLERS } from '../../../../src/systems/computer-player/road-build.js';
import {
  OPENING_SITE_SHORTAGE_POSTS,
  ROAD_SITE_SHORTAGE_POSTS,
  wantedCollectorGoods,
} from '../../../../src/systems/computer-player/workforce/collectors/index.js';
import { createSignpost } from '../../../../src/systems/index.js';
import { layRoad, roadNodeCount, roadNodes } from '../../../../src/systems/roads/index.js';
import { roadSitesByNode } from '../../../../src/systems/roads/site-index.js';
import { placeRoadSite } from '../../../../src/systems/roads/sites.js';
import {
  COMPUTER_IDLE_REPLAN_PERIOD_TICKS,
  idleReplanDue,
  idleReplanPeriodOf,
} from '../../../../src/systems/settlers/planner/idle-replan.js';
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
  oneLine,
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

/** A nation the seat may play other than its viking HQ's. */
const SARACEN = 2;

/** The first row the crew cases lay their hand-placed road sites on, clear of the HQ's body, and the
 *  rows between two of their rows. */
const SITE_ROW = HQ_Y + 8;
const SITE_ROW_STEP = 2;
const FIRST_SITE_X = 6;
const SITES_PER_ROW = 12;
/** Nodes between two hand-placed sites in a row, so no site's finish paves another. */
const SITE_SPACING = 3;
/** Two home sites east of the HQ that keep the seat's automatic builders busy, so the road sites wait
 *  for the road crew (roads come after every building site). */
const BUSY_SITES = [
  { x: HQ_X + 12, y: HQ_Y - 8 },
  { x: HQ_X + 12, y: HQ_Y + 8 },
];
/** Game ticks the laying run lasts: enough for the crew to fetch the HQ's stone and pave the route. */
const LAYING_RUN_TICKS = 6000;
/** What the fixture HQ holds of stone once filled. */
const HQ_STONE_CAPACITY = 150;
/** Ticks within which a roadster notices his run has no site left: a stone errand across the map. */
const RUN_END_TICKS = 600;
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

/** {@link roadSim} whose builders are busy raising {@link BUSY_SITES}. */
function busySim(seed: number): Simulation {
  const sim = roadSim(seed, CREW_CASE_BUILDERS);
  for (const { x, y } of BUSY_SITES) {
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, HOME_TYPE, VIKING),
      x,
      y,
      owner: SEAT,
      underConstruction: true,
    });
  }
  sim.step();
  return sim;
}

/** Hand-place `count` of the seat's road sites in rows from {@link SITE_ROW}. */
function placeSites(sim: Simulation, count: number, firstRow = SITE_ROW): void {
  for (let i = 0; i < count; i++) {
    sim.enqueueSetup({
      kind: 'placeRoadSite',
      x: FIRST_SITE_X + SITE_SPACING * (i % SITES_PER_ROW),
      y: firstRow + SITE_ROW_STEP * Math.floor(i / SITES_PER_ROW),
      tribe: VIKING,
      owner: SEAT,
    });
  }
  sim.step();
}

const roadsters = (sim: Simulation): Entity[] =>
  [...sim.world.query(Settler, BuildMode)].filter((e) => sim.world.get(e, BuildMode).kind === 'roads');

const named = (commands: readonly PlayerCommand[], e: Entity): PlayerCommand[] =>
  commands.filter((c) => 'entity' in c && c.entity === e);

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

  it("lays the seat's own nation's road even from a base of another nation", () => {
    const content = aiContent();
    const [viking] = content.tribes;
    if (viking === undefined) throw new Error('fixture tribe');
    const sim = roadSim(1, 0, {
      ...content,
      tribes: [...content.tribes, { ...viking, typeId: SARACEN, id: 'saracen' }],
    });
    // A map may hand a seat houses of a nation other than the one it plays.
    sim.enqueueSetup({ kind: 'setPlayerPlacementTribes', player: SEAT, tribes: [SARACEN] });
    sim.step();
    const placed = roadBuildModule.run(sim.world, ctxOf(sim, sim.tick), SEAT);
    expect(placed.length).toBeGreaterThan(0);
    for (const c of placed) if (c.kind === 'placeRoadSite') expect(c.tribe).toBe(SARACEN);
    // The seat may lay only its declared nation's road, so a viking site would never stand.
    apply(sim, placed);
    expect(sitesOf(sim)).toBe(placed.length);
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

  it(`keeps at most ${MAX_PENDING_ROAD_SITES} road sites pending`, () => {
    const sim = roadSim(1, 0);
    placeSites(sim, MAX_PENDING_ROAD_SITES);
    expect(sitesOf(sim)).toBe(MAX_PENDING_ROAD_SITES);
    expect(roadBuildModule.run(sim.world, ctxOf(sim, sim.tick), SEAT)).toEqual([]);
  });

  it('puts the road crew on roads, the backlog crew over a backlog, and the rest of the workforce leaves them be', () => {
    // A road site takes one builder, so the crew needs a site apiece.
    const few = busySim(1);
    placeSites(few, ROAD_CREW);
    const posted = collectModule
      .run(few.world, ctxOf(few, few.tick), SEAT)
      .filter((c) => c.kind === 'assignBuilder');
    expect(posted).toHaveLength(ROAD_CREW);

    const backlog = busySim(1);
    placeSites(backlog, ROAD_BACKLOG_SITES);
    const commands = collectModule.run(backlog.world, ctxOf(backlog, backlog.tick), SEAT);
    const crew = commands.filter((c) => c.kind === 'assignBuilder');
    expect(crew).toHaveLength(BACKLOG_ROAD_CREW);
    for (const c of crew) expect(backlog.world.has(c.site, RoadSite)).toBe(true);
    apply(backlog, commands);
    expect(roadsters(backlog)).toHaveLength(BACKLOG_ROAD_CREW);

    // A later decision neither posts another roadster nor re-jobs one it has.
    const later = collectModule.run(backlog.world, ctxOf(backlog, backlog.tick), SEAT);
    expect(later.filter((c) => c.kind === 'assignBuilder')).toEqual([]);
    for (const e of roadsters(backlog)) expect(named(later, e)).toEqual([]);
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

  it('hands a roadster back when no road site is left, and posts one again for new sites', () => {
    const sim = busySim(1);
    placeSites(sim, 1);
    apply(sim, collectModule.run(sim.world, ctxOf(sim, sim.tick), SEAT));
    const [roadster] = roadsters(sim);
    if (roadster === undefined) throw new Error('setup: no roadster posted');

    const site = [...sim.world.query(RoadSite)][0];
    if (site === undefined) throw new Error('setup: the road site is gone');
    apply(sim, [{ kind: 'cancelRoadSite', roadSite: site }]);
    // He re-plans once the errand he is on ends: the walk to the store for the site's stone.
    sim.run(RUN_END_TICKS);
    expect(sim.world.has(roadster, BuildMode)).toBe(false);
    expect(sim.world.get(roadster, Settler).jobType).toBe(BUILDER);

    placeSites(sim, 1);
    const terrain = terrainOf(sim);
    const newNode = terrain.nodeAt(FIRST_SITE_X, SITE_ROW);
    const newSite = roadSitesByNode(sim.world, terrain).get(newNode);
    if (newSite === undefined) throw new Error('setup: the new road site is gone');
    // Finished building approaches no longer hold the builders up: the first one whose idle beat
    // comes claims this site through his ordinary builder drive, so AI must not post another over him.
    const holder = (): Entity | undefined => sim.world.get(newSite, RoadSite).reservation?.builder;
    for (let i = 0; i < COMPUTER_IDLE_REPLAN_PERIOD_TICKS && holder() === undefined; i++) sim.step();
    const builder = holder();
    if (builder === undefined) throw new Error('no builder claimed the new road site within an idle period');
    expect(sim.world.get(builder, SiteAssignment).site).toBe(newSite);
    expect(
      collectModule.run(sim.world, ctxOf(sim, sim.tick), SEAT).filter((c) => c.kind === 'assignBuilder'),
    ).toEqual([]);
    sim.run(LAYING_RUN_TICKS);
    expect(sim.world.has(newSite, RoadSite)).toBe(false);
    expect(terrain.isRoad(newNode)).toBe(true);

    // Place an open site without advancing the builder drives: the AI can post its road crew
    // when it sees the work before an ordinary builder claims it. The post applies on a tick no idle
    // builder re-plans on, since one on its beat claims the site before a higher-id roadster is visited.
    const beatDue = (): boolean =>
      [...sim.world.query(Settler, IdleStand)].some(
        (e) =>
          sim.world.get(e, Settler).jobType === BUILDER &&
          idleReplanDue(sim.tick + 1, e, idleReplanPeriodOf(sim.world, e)),
      );
    for (let i = 0; i < COMPUTER_IDLE_REPLAN_PERIOD_TICKS && beatDue(); i++) sim.step();
    const openNode = terrain.nodeAt(FIRST_SITE_X + SITE_SPACING, SITE_ROW);
    placeRoadSite(sim.world, ctxOf(sim, sim.tick), {
      kind: 'placeRoadSite',
      x: FIRST_SITE_X + SITE_SPACING,
      y: SITE_ROW,
      tribe: VIKING,
      owner: SEAT,
    });
    const openSite = roadSitesByNode(sim.world, terrain).get(openNode);
    if (openSite === undefined) throw new Error('setup: no open road site');
    expect(sim.world.get(openSite, RoadSite).reservation).toBeNull();
    const again = collectModule.run(sim.world, ctxOf(sim, sim.tick), SEAT);
    // The one open site takes one roadster.
    const reposted = again.filter((c) => c.kind === 'assignBuilder');
    expect(reposted.map((c) => c.site)).toEqual([openSite]);
    apply(sim, again);
    for (const c of reposted) {
      expect(sim.world.get(c.entity, Settler).jobType).toBe(BUILDER);
      expect(sim.world.get(c.entity, BuildMode).kind).toBe('roads');
      expect(sim.world.get(c.entity, SiteAssignment).site).toBe(openSite);
    }
  });

  it("counts the road sites' stone as owed, so a stone shortage hires more gatherers", () => {
    const sim = roadSim(1, 0);
    const hq = entityOfBuilding(sim, HQ_TYPE);
    const comfort = supplyLines(aiContent(), DEFAULT_BUILD_ORDER, 'opening').get(STONE)?.comfort ?? 0;
    setStockAmount(sim.world, hq, STONE, comfort);
    const stoneTarget = (): number | undefined => {
      const ctx = ctxOf(sim, sim.tick);
      const supply = SeatSupply.of(
        sim.world,
        ctx,
        SEAT,
        ownedBuildings(sim.world, SEAT),
        DEFAULT_BUILD_ORDER,
      );
      return wantedCollectorGoods(sim.world, ctx, SEAT, oneLine([]), new Map(), supply).find(
        (w) => w.good.typeId === STONE,
      )?.target;
    };
    const calm = stoneTarget();
    if (calm === undefined) throw new Error('setup: stone is not a wanted good');

    placeSites(sim, MAX_PENDING_ROAD_SITES);
    const ctx = ctxOf(sim, sim.tick);
    const supply = SeatSupply.of(sim.world, ctx, SEAT, ownedBuildings(sim.world, SEAT), DEFAULT_BUILD_ORDER);
    expect(supply.surplus(STONE)).toBe(comfort - MAX_PENDING_ROAD_SITES);
    // The opening's one site shortage post, plus the paving good's own while road sites are pending.
    expect(stoneTarget()).toBe(calm + OPENING_SITE_SHORTAGE_POSTS + ROAD_SITE_SHORTAGE_POSTS);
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
