import { type ContentSet, MAP_AI_NO_CAP, type MapAiTask, parseContentSet } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import {
  JobAssignment,
  MapAiState,
  mapAiEntity,
  Owner,
  Settler,
  WaveMarch,
} from '../../../src/components/index.js';
import type { Command } from '../../../src/core/commands/index.js';
import type { Entity } from '../../../src/ecs/world.js';
import type { Simulation } from '../../../src/index.js';
import { AI_HANDLER_ROUND_TICKS } from '../../../src/systems/ai-shared/cadence.js';
import type { TowerCrewRule } from '../../../src/systems/ai-shared/military/defence/index.js';
import { threatWatchNodes } from '../../../src/systems/ai-shared/military/defence/threat.js';
import { planSettlementDefence } from '../../../src/systems/ai-shared/military/settlement-defence.js';
import type { SystemContext } from '../../../src/systems/index.js';
import { plannedArchers } from '../../../src/systems/map-ai/towers.js';
import { MILITARY_MODE } from '../../../src/systems/readviews/index.js';
import { ctxOf } from '../../fixtures/context.js';
import {
  armedContent,
  CONDITION_ALWAYS,
  FOE,
  placeBuilt,
  planSim,
  programOf,
  SEAT,
  SPEARMAN,
  seatRow,
  spawnMen,
  VIKING,
} from '../../fixtures/map-ai-seat.js';
import { grassNodeMap } from '../../fixtures/terrain.js';

const MAP = 128;
const TOWER_TYPE = 15;
const CARRIER = 24;
/** The two bow classes, each with a post of its own on the tower, and the class they are drilled from. */
const SHORT_BOW = 40;
const LONG_BOW = 41;
const UNARMED_SOLDIER = 31;
/** The weapon row the long bow takes beside the fixture's. */
const LONG_BOW_ROW = 7;
const POSTS_PER_CLASS = 4;
/** Two towers near enough for every archer to reach either, and as many archers of each class as both
 *  towers' posts of it take. */
const TOWERS = [
  { x: 40, y: 60 },
  { x: 60, y: 60 },
];
const ARCHERS_PER_CLASS = 2 * POSTS_PER_CLASS;
const SHORT_BOWS_AT = { x: 34, y: 52 };
const LONG_BOWS_AT = { x: 34, y: 68 };
/** Long enough for the plan to judge its tasks and the settlement defence to post the men it wants. */
const SETTLE_TICKS = 4 * AI_HANDLER_ROUND_TICKS;
/** An attack band's target, near enough that its men stand there within {@link BAND_THERE_TICKS}. */
const BAND_TARGET = { x: 64, y: 90, range: 10 };
const BAND_THERE_TICKS = 2 * SETTLE_TICKS;
/** A crew of five on two posts of four: three on the first post, two on the second. */
const FIVE = 5;
const FIVE_DEALT = [3, 2];

/** The fixture's tower with a long-bow post beside its short-bow one, the long bow armed as the short. */
function towerContent(): ContentSet {
  const base = armedContent();
  const shortBow = base.weapons.find((w) => w.tribeType === VIKING && w.jobType === SHORT_BOW);
  if (shortBow === undefined) throw new Error('setup: the fixture arms no short bow');
  return parseContentSet({
    ...base,
    jobs: [...base.jobs, { typeId: LONG_BOW, id: 'soldier_bow_long', baseJob: UNARMED_SOLDIER }],
    weapons: [
      ...base.weapons,
      { ...shortBow, typeId: LONG_BOW_ROW, id: 'viking_bow_long', jobType: LONG_BOW },
    ],
    buildings: base.buildings.map((b) =>
      b.typeId === TOWER_TYPE
        ? {
            ...b,
            workers: [
              { jobType: SHORT_BOW, count: POSTS_PER_CLASS },
              { jobType: LONG_BOW, count: POSTS_PER_CLASS },
              { jobType: CARRIER, count: POSTS_PER_CLASS },
            ],
          }
        : b,
    ),
  });
}

const manTowers = (archers: number, condition = CONDITION_ALWAYS): MapAiTask => ({
  kind: 'manTowers',
  priority: 1,
  condition,
  archers,
});

function towerSim(
  tasks: readonly MapAiTask[],
  rows: Parameters<typeof seatRow>[1] = {},
): { sim: Simulation; towers: Entity[]; shortBows: Entity[] } {
  const sim = planSim(grassNodeMap(MAP, MAP), seatRow(tasks, rows), towerContent());
  const towers = TOWERS.map((at) => placeBuilt(sim, TOWER_TYPE, at, SEAT));
  const shortBows = spawnMen(sim, ARCHERS_PER_CLASS, SHORT_BOWS_AT, SEAT, SHORT_BOW);
  spawnMen(sim, ARCHERS_PER_CLASS, LONG_BOWS_AT, SEAT, LONG_BOW);
  return { sim, towers, shortBows };
}

/** The men posted on `tower`: short bows, long bows. */
function crewOf(sim: Simulation, tower: Entity): number[] {
  const posted = [...sim.world.query(Settler, JobAssignment)].filter(
    (e) => sim.world.get(e, JobAssignment).workplace === tower,
  );
  return [SHORT_BOW, LONG_BOW].map(
    (job) => posted.filter((e) => sim.world.get(e, Settler).jobType === job).length,
  );
}

const crewsOf = (sim: Simulation, towers: readonly Entity[]): number[][] =>
  towers.map((tower) => crewOf(sim, tower));

/** The system context with the seat's plan, which the tower crew reads. */
function planCtx(sim: Simulation): SystemContext {
  return { ...ctxOf(sim), ...(sim.mapAiScript !== undefined ? { mapAiScript: sim.mapAiScript } : {}) };
}

/** The settlement defence's orders for the seat this tick, as the plan's crew reads them. */
function defenceOrders(sim: Simulation): Command[] {
  const ctx = planCtx(sim);
  if (ctx.terrain === undefined) throw new Error('setup: the fixture map builds no terrain graph');
  return [...planSettlementDefence(sim.world, ctx, ctx.terrain, SEAT, false).commands];
}

function apply(sim: Simulation, commands: readonly Command[]): void {
  for (const command of commands) sim.enqueueSetup(command);
  sim.step();
}

describe('ai program - manning the towers', () => {
  it('keeps the crew its largest held task names on every tower, dealt over the posts in turn, or every post', () => {
    const crews = (tasks: readonly MapAiTask[]): number[][] => {
      const { sim, towers } = towerSim(tasks);
      sim.run(SETTLE_TICKS);
      return crewsOf(sim, towers);
    };
    // Without the task the towers keep their quiet crew, one man of each class.
    expect(crews([])).toEqual([
      [1, 1],
      [1, 1],
    ]);
    expect(crews([manTowers(1), manTowers(FIVE)])).toEqual([FIVE_DEALT, FIVE_DEALT]);
    expect(crews([manTowers(FIVE), manTowers(MAP_AI_NO_CAP)])).toEqual([
      [POSTS_PER_CLASS, POSTS_PER_CLASS],
      [POSTS_PER_CLASS, POSTS_PER_CLASS],
    ]);
  });

  it('mans the towers before an attack band, and takes back the archers a band holds once the task holds', () => {
    const attack: MapAiTask = {
      kind: 'attack',
      priority: 10,
      condition: CONDITION_ALWAYS,
      ...BAND_TARGET,
      min: 0,
      max: 0,
      rallyX: BAND_TARGET.x,
      rallyY: BAND_TARGET.y,
      stance: MILITARY_MODE.ATTACK,
    };
    const bandOf = (sim: Simulation) => programOf(sim).soldiers.filter((record) => record.task === 0).length;
    const both = towerSim([attack, manTowers(FIVE)]);
    both.sim.run(SETTLE_TICKS);
    expect(crewsOf(both.sim, both.towers)).toEqual([FIVE_DEALT, FIVE_DEALT]);
    expect(bandOf(both.sim)).toBe(2 * ARCHERS_PER_CLASS - 2 * FIVE);

    // The task holds only once the band has every archer standing at its target.
    const { sim, towers } = towerSim([attack, manTowers(FIVE, 0)], {
      conditions: [{ kind: 'onTime', slot: 0, ticks: BAND_THERE_TICKS }],
    });
    sim.run(BAND_THERE_TICKS);
    expect(bandOf(sim)).toBe(2 * ARCHERS_PER_CLASS);
    sim.run(SETTLE_TICKS);
    expect(crewsOf(sim, towers)).toEqual([FIVE_DEALT, FIVE_DEALT]);
    expect(bandOf(sim)).toBe(2 * ARCHERS_PER_CLASS - 2 * FIVE);
  });

  it("leaves the men the computer player's own wave marches with to it, where the plan alone claims them", () => {
    const { sim, towers, shortBows } = towerSim([manTowers(FIVE)]);
    const [first] = towers;
    if (first === undefined) throw new Error('setup: no tower');
    sim.run(SETTLE_TICKS);
    // The first tower loses its short bows; the ones still free march with a wave.
    for (const e of shortBows)
      if (sim.world.tryGet(e, JobAssignment)?.workplace === first) sim.world.destroy(e);
    const free = shortBows.filter((e) => sim.world.isAlive(e) && !sim.world.has(e, JobAssignment));
    const wave = sim.world.create();
    sim.world.add(wave, Owner, { player: SEAT });
    sim.world.add(wave, WaveMarch, {
      target: first,
      gatherAt: null,
      since: sim.tick,
      firstArrival: null,
      men: free,
      catapults: [],
    });
    const ctx = planCtx(sim);
    const carrier = mapAiEntity(sim.world, SEAT);
    if (ctx.terrain === undefined || carrier === null) throw new Error('setup: no terrain or program');
    const terrain = ctx.terrain;
    const claims = (rule: TowerCrewRule) =>
      plannedArchers(sim.world, ctx, terrain, SEAT, sim.world.mut(carrier, MapAiState), rule, () => []) ??
      new Set();
    const marching = (claimed: ReadonlySet<Entity>) => free.filter((e) => claimed.has(e));
    expect(free.length).toBeGreaterThan(0);
    expect(marching(claims('map-ai'))).not.toEqual([]);
    expect(marching(claims('computer-player'))).toEqual([]);
  });

  it('fills every post while a raider is near and keeps its crew once he is gone', () => {
    const { sim, towers } = towerSim([manTowers(FIVE)]);
    const [tower] = towers;
    const [at] = TOWERS;
    if (tower === undefined || at === undefined) throw new Error('setup: no tower');
    sim.run(SETTLE_TICKS);
    expect(crewOf(sim, tower)).toEqual(FIVE_DEALT);

    const watch = threatWatchNodes(ctxOf(sim), VIKING);
    const [raider] = spawnMen(sim, 1, { x: at.x - watch, y: at.y }, FOE, SPEARMAN);
    if (raider === undefined) throw new Error('setup: the raider spawn was refused');
    apply(sim, defenceOrders(sim));
    expect(crewOf(sim, tower)).toEqual([POSTS_PER_CLASS, POSTS_PER_CLASS]);

    sim.world.destroy(raider);
    for (let decision = 0; decision < POSTS_PER_CLASS; decision++) apply(sim, defenceOrders(sim));
    expect(crewOf(sim, tower)).toEqual(FIVE_DEALT);
  });
});
