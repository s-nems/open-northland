import { beforeAll, describe, expect, it } from 'vitest';
import { Health } from '../../../../../src/components/index.js';
import type { Entity } from '../../../../../src/ecs/world.js';
import {
  exportSaveGame,
  parseSaveGame,
  restoreSimulation,
  type Simulation,
  serializeSaveGame,
} from '../../../../../src/index.js';
import { everySettlerOf } from '../../../../../src/systems/ai-shared/home-roster.js';
import { takeCensus } from '../../../../../src/systems/ai-shared/military/census.js';
import { planSettlementDefence } from '../../../../../src/systems/ai-shared/military/settlement-defence.js';
import { garrisonWant } from '../../../../../src/systems/computer-player/colony/settlement/garrison.js';
import { minutesToTicks } from '../../../../../src/systems/computer-player/game-phase.js';
import { nodeOfEntity } from '../../../../../src/systems/computer-player/military/operations/raid-target.js';
import {
  blankColony,
  colonyIslands,
  colonyState,
  colonyWorld,
  garrisonContent,
  mooredShip,
  SMALL_SHIP,
  SPEARMAN,
  stepUntil,
} from '../../../../fixtures/colony-islands.js';
import { ctxOf } from '../../../../fixtures/context.js';
import { SEAT, VIKING } from '../../support.js';

const SITE_DUE_TICKS = minutesToTicks(2);
const SCOUT_DUE_TICKS = minutesToTicks(12);
const LANDING_DUE_TICKS = minutesToTicks(16);
const GARRISON_DUE_TICKS = minutesToTicks(40);
const RAID_DUE_TICKS = minutesToTicks(6);
const AFTER_SAVE_TICKS = minutesToTicks(3);
const SECOND_SHIP_AT = { x: 90, y: 100 };
/** Home's spearmen: past the army floor, so a sixth of them may sail. */
const ARMY = 18;
const ARMY_ROW = 9;
const ARMY_AT = { x: 10, y: 90 };
const ARMY_STEP = 2;
const ENEMY = 5;
const RAIDERS = 2;
const RAID_NEAR = 6;
const GARRISON_LEAST = 3;
/** A raider falls to a few blows. */
const RAIDER_HITPOINTS = 2000;

function spawnArmy(sim: Simulation, jobType: number): void {
  for (let i = 0; i < ARMY; i++)
    sim.enqueueSetup({
      kind: 'spawnSettler',
      jobType,
      x: ARMY_AT.x + ARMY_STEP * (i % ARMY_ROW),
      y: ARMY_AT.y + ARMY_STEP * Math.floor(i / ARMY_ROW),
      tribe: VIKING,
      owner: SEAT,
    });
}

/** The colony's garrison of `jobType` standing on its land, once its first men landed. */
function garrisonedWorld(jobType = SPEARMAN): Simulation {
  const sim = colonyWorld(7, garrisonContent());
  spawnArmy(sim, jobType);
  stepUntil(sim, SITE_DUE_TICKS, () => colonyState(sim) !== undefined);
  mooredShip(sim);
  stepUntil(sim, SCOUT_DUE_TICKS, () => colonyState(sim)?.phase === 'fittingOut');
  mooredShip(sim, SMALL_SHIP, SECOND_SHIP_AT);
  if (!stepUntil(sim, LANDING_DUE_TICKS, () => (colonyState(sim)?.route?.ship ?? null) !== null))
    throw new Error('setup: no route');
  if (!stepUntil(sim, GARRISON_DUE_TICKS, () => ashore(sim).length >= GARRISON_LEAST))
    throw new Error('setup: no garrison ashore');
  return sim;
}

/** The garrison men standing on the colony's land. */
function ashore(sim: Simulation): Entity[] {
  const colony = colonyState(sim);
  const terrain = ctxOf(sim).terrain;
  if (colony === undefined || terrain === undefined) return [];
  return colony.garrison.filter((e) => {
    const at = sim.world.isAlive(e) ? nodeOfEntity(sim.world, e) : null;
    return at !== null && terrain.componentOf(terrain.nodeAtClamped(at.hx, at.hy)) === colony.land;
  });
}

describe('the garrison a colony wants', () => {
  /** Two towers' archers with no threat and nothing grown. */
  const LEAST = 6;
  const PEOPLE = 20;
  const WORKSHOPS = 3;
  /** A man per four of its people and one per workshop on top of its least. */
  const GROWN = LEAST + PEOPLE / 4 + WORKSHOPS;
  const MOST = 20;
  const HUGE = 400;
  const running = blankColony(0);
  const worth = { people: PEOPLE, workshops: WORKSHOPS, fed: true };

  it('grows with the colony while it feeds everyone, up to a cap', () => {
    expect(garrisonWant(running, 0, { people: 0, workshops: 0, fed: true })).toBe(LEAST);
    expect(garrisonWant(running, 0, worth)).toBe(GROWN);
    expect(garrisonWant(running, 0, { ...worth, fed: false })).toBe(LEAST);
    expect(garrisonWant(running, 0, { ...worth, people: HUGE })).toBe(MOST);
    expect(garrisonWant(blankColony(0, { phase: 'founding' }), 0, worth)).toBe(0);
  });
});

describe('a garrisoned colony', () => {
  let sim: Simulation;
  let men: Entity[];
  beforeAll(() => {
    sim = garrisonedWorld();
    men = ashore(sim);
  });

  it('holds men taken from the home army, who leave its census', () => {
    expect(men.length).toBe(GARRISON_LEAST);
    const ready = takeCensus(sim.world, ctxOf(sim), SEAT).ready;
    expect(men.some((e) => ready.includes(e))).toBe(false);
    expect(ready.length).toBe(ARMY - GARRISON_LEAST);
  });

  it('comes back from a save exactly as it would have gone on', () => {
    const saved = parseSaveGame(JSON.parse(serializeSaveGame(exportSaveGame(sim))));
    const copy = restoreSimulation(saved, { content: garrisonContent(), map: colonyIslands() });
    expect(colonyState(copy)?.garrison).toEqual(colonyState(sim)?.garrison);
    for (let t = 0; t < AFTER_SAVE_TICKS; t++) {
      sim.step();
      copy.step();
    }
    expect(copy.hashState()).toBe(sim.hashState());
  });

  it('beats off a small raid on its own, without the home army', () => {
    const site = colonyState(sim)?.site;
    if (site === undefined) throw new Error('no site');
    for (let i = 0; i < RAIDERS; i++)
      sim.enqueueSetup({
        kind: 'spawnSettler',
        jobType: SPEARMAN,
        x: site.hx + RAID_NEAR,
        y: site.hy + i,
        tribe: VIKING,
        owner: ENEMY,
      });
    sim.step();
    const raiders = everySettlerOf(sim.world, ENEMY);
    expect(raiders.length).toBe(RAIDERS);
    for (const e of raiders) sim.world.mut(e, Health).hitpoints = RAIDER_HITPOINTS;
    const ctx = ctxOf(sim);
    const terrain = ctx.terrain;
    if (terrain === undefined) throw new Error('no terrain');
    expect(planSettlementDefence(sim.world, ctx, terrain, SEAT, true).raid).toBeNull();
    expect(stepUntil(sim, RAID_DUE_TICKS, () => raiders.every((e) => !sim.world.isAlive(e)))).toBe(true);
    expect(colonyState(sim)?.phase).toBe('running');
    expect(colonyState(sim)?.threat?.men).toBe(RAIDERS);
  });
});
