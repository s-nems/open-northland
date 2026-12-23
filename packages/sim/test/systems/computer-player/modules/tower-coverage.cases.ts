import { hexDistanceBetween } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { mapBriefOf, Settler } from '../../../../src/components/index.js';
import { Simulation } from '../../../../src/index.js';
import { withinNodeRadius } from '../../../../src/nav/node-circle.js';
import type { EnemyFire } from '../../../../src/systems/ai-shared/military/defence/index.js';
import { ownedBuildings } from '../../../../src/systems/ai-shared/seat-roster.js';
import { scheduledTowers } from '../../../../src/systems/computer-player/build-order/ground/front.js';
import {
  defenceCircleOf,
  defenceGain,
  TOWER_APART_PCT,
  towerPlan,
  towerSpot,
} from '../../../../src/systems/computer-player/build-order/towers/tower-defence.js';
import { minutesToTicks } from '../../../../src/systems/computer-player/game-phase.js';
import {
  BUILD_SEARCH_MAX_RADIUS_NODES,
  buildOrderModule,
} from '../../../../src/systems/computer-player/index.js';
import { seatTerritoryOf } from '../../../../src/systems/computer-player/knowledge/map-intent/index.js';
import {
  ASSUMED_PEACE_TICKS,
  TOWER_LEAD_TICKS,
} from '../../../../src/systems/computer-player/military/deadline.js';
import { SUCCESSFUL_IF } from '../../../../src/systems/missions/index.js';
import { aiContent } from '../../../fixtures/ai-content.js';
import { placedType, placing } from '../../../fixtures/buildings.js';
import { grassNodeMap } from '../../../fixtures/terrain.js';
import {
  aiSim,
  BAKERY_TYPE,
  COLLECTOR,
  completeSites,
  ctxOf,
  HOME_TYPE,
  HQ_X,
  HQ_Y,
  makeAiSeat,
  oneLine,
  PAST_HQ_DEFENCE_DX,
  placeHq,
  SEAT,
  SPEARMAN,
  STOCK_TOP_TYPE,
  TOWER_TYPE,
  VIKING,
} from '../support.js';

/** No enemy shooter anywhere. */
const NO_FIRE: EnemyFire = { reaches: () => false, around: () => NO_FIRE };

describe('build-order tower and store coverage', () => {
  const coverage = buildOrderModule(oneLine([{ kind: 'towerCoverage', building: 'tower_01' }]));

  /** The defence circle a fixture tower throws from `(x, y)`. */
  const towerCircle = (x: number, y: number) => {
    const circle = defenceCircleOf(ctxOf(aiSim()), placing(aiContent(), TOWER_TYPE, VIKING), {
      hx: x,
      hy: y,
    });
    if (circle === null) throw new Error('setup: the fixture tower has no defence circle');
    return circle;
  };

  it('rests while every building sits in the HQ circle, then covers an outlying one', () => {
    const sim = new Simulation({ seed: 1, content: aiContent(), map: grassNodeMap(160, 32) });
    sim.enqueueSetup({ kind: 'setPlayerPlacementTribes', player: SEAT, tribes: [VIKING] });
    placeHq(sim);
    sim.step();
    expect([...coverage.run(sim.world, ctxOf(sim), SEAT)]).toEqual([]);

    // A home just past the HQ's defence circle: the next decision places a tower whose circle holds it.
    const FAR = { x: HQ_X + PAST_HQ_DEFENCE_DX, y: HQ_Y };
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, HOME_TYPE, VIKING),
      x: FAR.x,
      y: FAR.y,
      owner: SEAT,
    });
    sim.step();
    const order = [...coverage.run(sim.world, ctxOf(sim), SEAT)][0];
    if (order?.kind !== 'placeBuilding') throw new Error('expected a tower placement');
    expect(placedType(sim.content, order)).toBe(TOWER_TYPE);
    expect(order.underConstruction).toBe(true);
    expect(hexDistanceBetween(order.x, order.y, FAR.x, FAR.y)).toBeLessThanOrEqual(
      towerCircle(order.x, order.y).radius,
    );
    const nearest = Math.min(
      Math.abs(order.x - HQ_X) + Math.abs(order.y - HQ_Y),
      Math.abs(order.x - FAR.x) + Math.abs(order.y - FAR.y),
    );
    expect(nearest).toBeLessThanOrEqual(BUILD_SEARCH_MAX_RADIUS_NODES);

    // The tower SITE already defends; a finished tower keeps the entry met - and the entry is perpetual:
    // a home past the tower's circle re-arms it.
    sim.enqueueSetup(order);
    sim.step();
    expect([...coverage.run(sim.world, ctxOf(sim), SEAT)]).toEqual([]);
    completeSites(sim);
    expect([...coverage.run(sim.world, ctxOf(sim), SEAT)]).toEqual([]);
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, HOME_TYPE, VIKING),
      x: order.x + towerCircle(order.x, order.y).radius + 1,
      y: HQ_Y,
      owner: SEAT,
    });
    sim.step();
    expect([...coverage.run(sim.world, ctxOf(sim), SEAT)]).toHaveLength(1);
  });

  /** The map's east edge, where {@link raidedFromEast}'s spearmen spawn. */
  const RAID_X = 63;
  /** A seat raided at `tick` by spearmen spawned at the map's east edge, with the context that forecasts it. */
  const raidedFromEast = (sim: Simulation, tick = 0) => {
    const anchor = seatTerritoryOf(mapBriefOf(sim.world), SEAT)?.anchor;
    if (anchor === undefined) throw new Error('setup: the seat has no start in the map brief');
    const RAIDER = 6;
    const results = [
      {
        opcode: 'SetHumanX' as const,
        player: RAIDER,
        tribe: VIKING,
        job: SPEARMAN,
        point: { hx: RAID_X, hy: HQ_Y },
        humanId: 1,
        behaviour: 0,
        amount: 6,
      },
      { opcode: 'SendHuman' as const, humanId: 1, point: anchor },
    ];
    const mission = { successfullIf: SUCCESSFUL_IF.all, active: true, visible: false, goals: [], results };
    return { ...ctxOf(sim, tick), missions: { missions: [mission] } };
  };

  it('places no tower where the defence already meets its want, so towers never clump', () => {
    const sim = new Simulation({ seed: 1, content: aiContent(), map: grassNodeMap(160, 32) });
    sim.enqueueSetup({ kind: 'setPlayerPlacementTribes', player: SEAT, tribes: [VIKING] });
    placeHq(sim);
    const FAR = { x: HQ_X + PAST_HQ_DEFENCE_DX, y: HQ_Y };
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, HOME_TYPE, VIKING),
      ...FAR,
      owner: SEAT,
    });
    sim.step();
    const ctx = ctxOf(sim);
    const tower = { by: 'tower', building: 'tower_01' } as const;
    const value = towerCircle(FAR.x, FAR.y).value;
    // Two towers' worth wanted over the home: the first tower halves its gap, the second closes it.
    const wants = { village: 2 * value, front: 2 * value };
    const shortOf = () =>
      towerPlan(sim.world, ctx, SEAT, ownedBuildings(sim.world, SEAT), { ...tower, wants })?.short ?? [];
    const placed: { hx: number; hy: number }[] = [];
    for (const has of [0, value]) {
      const short = shortOf();
      expect(short.map((t) => [t.node, t.has])).toEqual([[{ hx: FAR.x, hy: FAR.y }, has]]);
      const plan = towerPlan(sim.world, ctx, SEAT, ownedBuildings(sim.world, SEAT), { ...tower, wants });
      if (plan === null) throw new Error('setup: no plan');
      const terrain = sim.terrain;
      const type = aiContent().buildings.find((b) => b.typeId === TOWER_TYPE);
      if (terrain === undefined || type === undefined) throw new Error('setup: no terrain or tower type');
      const spot = towerSpot(sim.world, ctx, terrain, SEAT, plan, type, VIKING, NO_FIRE, false);
      if (spot === null) throw new Error('expected a tower spot');
      // Never beside a tower already standing: at least half a radius off.
      for (const t of placed)
        expect(hexDistanceBetween(t.hx, t.hy, spot.hx, spot.hy)).toBeGreaterThanOrEqual(
          Math.floor((towerCircle(t.hx, t.hy).radius * TOWER_APART_PCT) / 100),
        );
      placed.push(spot);
      expect(defenceGain(plan, spot.hx, spot.hy, towerCircle(spot.hx, spot.hy).radius, value)).toBe(value);
      sim.enqueueSetup({
        kind: 'placeBuilding',
        ...placing(sim.content, TOWER_TYPE, VIKING),
        x: spot.hx,
        y: spot.hy,
        owner: SEAT,
      });
      sim.step();
    }
    expect(shortOf()).toEqual([]);
  });

  it('raises the towers a forecast attack wants wave by wave, from the tower lead before each', () => {
    const sim = aiSim();
    placeHq(sim);
    makeAiSeat(sim, SEAT);
    sim.step();
    const RAID_MINUTES = 40;
    const SECONDS_PER_MINUTE = 60;
    const RAID_TICK = minutesToTicks(RAID_MINUTES);
    const at = (tick: number) => {
      const ctx = raidedFromEast(sim, tick);
      const mission = ctx.missions.missions[0];
      if (mission === undefined) throw new Error('setup: no raid');
      // The raid fires on a timer, so it is forecast at its tick.
      const timed = {
        ...mission,
        goals: [{ opcode: 'TimeGone' as const, seconds: RAID_MINUTES * SECONDS_PER_MINUTE }],
      };
      return scheduledTowers(sim.world, { ...ctx, missions: { missions: [timed] } }, SEAT);
    };
    expect(at(0)).toBe(0);
    expect(at(RAID_TICK - TOWER_LEAD_TICKS - 1)).toBe(0);
    expect(at(RAID_TICK - TOWER_LEAD_TICKS)).toBeGreaterThan(0);
    // The assumed peace end is the last deadline: past its lead nothing caps the ring.
    expect(at(ASSUMED_PEACE_TICKS - TOWER_LEAD_TICKS)).toBeNull();
  });

  describe('store coverage', () => {
    /** A store circle small enough for the fixture map to hold ground outside it. */
    const radius = 19;
    const stores = buildOrderModule(oneLine([{ kind: 'storeCoverage', building: 'stock_02', radius }]));
    const place = (sim: Simulation, buildingType: number, x: number, y: number): void =>
      sim.enqueueSetup({
        kind: 'placeBuilding',
        ...placing(sim.content, buildingType, VIKING),
        x,
        y,
        owner: SEAT,
      });
    const next = (sim: Simulation) => [...stores.run(sim.world, ctxOf(sim), SEAT)][0];
    const flagAt = (sim: Simulation, at: { x: number; y: number }): void => {
      const before = new Set(sim.world.query(Settler));
      sim.enqueueSetup({
        kind: 'spawnSettler',
        jobType: COLLECTOR,
        x: at.x + 2,
        y: at.y,
        tribe: VIKING,
        owner: SEAT,
      });
      sim.step();
      const gatherer = [...sim.world.query(Settler)].find((e) => !before.has(e));
      if (gatherer === undefined) throw new Error('setup: no gatherer');
      sim.enqueueSetup({ kind: 'setWorkFlag', entity: gatherer, x: at.x, y: at.y });
      sim.step();
    };

    it('covers an outlying workshop with a warehouse clear of every store, and no home or tower', () => {
      const sim = aiSim();
      placeHq(sim);
      // A home and a tower out at the edge need no warehouse beside them.
      place(sim, HOME_TYPE, HQ_X + 31, HQ_Y);
      place(sim, TOWER_TYPE, HQ_X - 31, HQ_Y);
      sim.step();
      expect(next(sim)).toBeUndefined();

      const FAR = { x: HQ_X + 29, y: HQ_Y };
      place(sim, BAKERY_TYPE, FAR.x, FAR.y);
      sim.step();
      const order = next(sim);
      if (order?.kind !== 'placeBuilding') throw new Error('expected a warehouse placement');
      expect(placedType(sim.content, order)).toBe(STOCK_TOP_TYPE);
      expect(withinNodeRadius(order.x, order.y, FAR.x, FAR.y, radius)).toBe(true);
      // Not beside the HQ, itself a store: the new circle starts where the HQ's ends.
      expect(withinNodeRadius(HQ_X, HQ_Y, order.x, order.y, radius)).toBe(false);

      sim.enqueueSetup(order);
      sim.step();
      expect(next(sim)).toBeUndefined();
    });

    it("covers a gatherer's work flag, where the mined goods pile up", () => {
      const sim = aiSim();
      placeHq(sim);
      const FLAG = { x: HQ_X - 28, y: HQ_Y + 6 };
      flagAt(sim, FLAG);
      const order = next(sim);
      if (order?.kind !== 'placeBuilding') throw new Error('expected a warehouse placement at the flag');
      expect(withinNodeRadius(order.x, order.y, FLAG.x, FLAG.y, radius)).toBe(true);
      sim.enqueueSetup(order);
      sim.step();
      expect(next(sim)).toBeUndefined();
    });

    it('passes a flag beyond the build reach over and covers the next target', () => {
      // A long map: the first gatherer's flag lies far past any spot the seat may build on.
      const sim = new Simulation({ seed: 1, content: aiContent(), map: grassNodeMap(240, 32) });
      placeHq(sim);
      const FAR = { x: HQ_X + 190, y: HQ_Y };
      const NEAR = { x: HQ_X + 28, y: HQ_Y };
      flagAt(sim, FAR);
      flagAt(sim, NEAR);
      const order = next(sim);
      if (order?.kind !== 'placeBuilding') throw new Error('expected a warehouse placement at the near flag');
      expect(withinNodeRadius(order.x, order.y, NEAR.x, NEAR.y, radius)).toBe(true);
      sim.enqueueSetup(order);
      sim.step();
      // The far flag stays uncovered, and the entry rests rather than stalling on it.
      expect(next(sim)).toBeUndefined();
    });
  });
});
