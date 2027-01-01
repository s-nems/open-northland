import { describe, expect, it } from 'vitest';
import {
  AssistantRecruit,
  AttackOrder,
  aiControlEntity,
  ComputerStrategy,
  Equipment,
  Female,
  JobAssignment,
  type MapAiScript,
  MapAiState,
  MissionObjectId,
  recordHumanDeath,
  Settler,
  setSettlerJob,
  TrainingOrder,
  WaveMarch,
} from '../../../../src/components/index.js';
import type { PlayerCommand } from '../../../../src/core/commands/index.js';
import { fx } from '../../../../src/core/fixed.js';
import type { Entity } from '../../../../src/ecs/world.js';
import type { Simulation } from '../../../../src/index.js';
import { ownedSettlers } from '../../../../src/systems/ai-shared/seat-roster.js';
import {
  DEMOBILIZE_UNTIL_TICK,
  demobilizeSoldiers,
} from '../../../../src/systems/computer-player/workforce/demobilize.js';
import { WORKING_MEN_MIN } from '../../../../src/systems/computer-player/workforce/working-men.js';
import { towerPostFor } from '../../../../src/systems/conflict/tower-post.js';
import { placing } from '../../../fixtures/buildings.js';
import { WOMAN_FIELDS } from '../../../fixtures/settler.js';
import {
  aiSim,
  BARRACKS_TYPE,
  BOWMAN,
  BUILDER,
  CIVILIST,
  ctxOf,
  entityOfBuilding,
  HQ_X,
  HQ_Y,
  makeAiSeat,
  placeHq,
  SEAT,
  SPEAR,
  SPEARMAN,
  seatEconomy,
  spawnMen,
  TOWER_TYPE,
  VIKING,
} from '../support.js';

/** The soldiers a seat is placed with, beside a few civilians. */
const START_SOLDIERS = 3;
const START_CIVILIANS = 2;
/** A barracks clear of the headquarters. */
const BARRACKS_AT = { x: HQ_X + 10, y: HQ_Y };
const TOWER_AT = { x: HQ_X - 14, y: HQ_Y };
/** Long enough for the seat's first workforce decisions to run and their trade changes to land. */
const SETTLE_TICKS = 400;

function startSeat(options: { readonly barracks?: boolean } = {}): Simulation {
  const sim = aiSim();
  placeHq(sim);
  if (options.barracks === true) {
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, BARRACKS_TYPE, VIKING),
      ...BARRACKS_AT,
      owner: SEAT,
    });
  }
  spawnMen(sim, START_SOLDIERS, SPEARMAN);
  spawnMen(sim, START_CIVILIANS);
  makeAiSeat(sim, SEAT);
  sim.step();
  return sim;
}

function soldiers(sim: Simulation): Entity[] {
  return ownedSettlers(sim.world, SEAT).filter((e) => sim.world.get(e, Settler).jobType === SPEARMAN);
}

const retrades = (commands: readonly PlayerCommand[]): PlayerCommand[] =>
  commands.filter((c) => c.kind === 'setJob');

describe('demobilizeSoldiers', () => {
  it("turns the seat's start soldiers into builders, who stay builders", () => {
    const sim = startSeat();
    const start = soldiers(sim);
    expect(start).toHaveLength(START_SOLDIERS);
    expect(demobilizeSoldiers(sim.world, ctxOf(sim, sim.tick), SEAT, BUILDER)).toEqual(
      start.map((entity) => ({ kind: 'setJob', entity, jobType: BUILDER })),
    );
    sim.run(SETTLE_TICKS);
    expect(soldiers(sim)).toEqual([]);
    for (const e of start) expect(sim.world.get(e, Settler).jobType).not.toBe(SPEARMAN);
  });

  it('keeps a soldier a map script addresses', () => {
    const sim = startSeat();
    const [scripted, ...rest] = soldiers(sim);
    if (scripted === undefined) throw new Error('setup: a start soldier');
    sim.world.add(scripted, MissionObjectId, { id: 1 });
    const commands = retrades(demobilizeSoldiers(sim.world, ctxOf(sim, sim.tick), SEAT, BUILDER));
    expect(commands.map((c) => ('entity' in c ? c.entity : null))).toEqual(rest);
  });
});

describe('a seat short of working men', () => {
  /** More soldiers than the seat can be short of workers. */
  const SURVIVORS = WORKING_MEN_MIN + 3;
  /** Past the start, in which a seat without a barracks turns every soldier. */
  const LATE_TICK = 2 * DEMOBILIZE_UNTIL_TICK;
  /** Long enough for several drafts at the barracks. */
  const REBUILD_TICKS = 3000;

  /** A seat with a barracks, a woman unless it is a `garrison`, `workers` civilians and {@link SURVIVORS}
   *  soldiers, that has lost `dead` civilians. */
  function stricken(
    workers: number,
    { garrison = false, dead = WORKING_MEN_MIN }: { garrison?: boolean; dead?: number } = {},
  ): { sim: Simulation; men: Entity[]; barracks: Entity } {
    const sim = aiSim();
    placeHq(sim);
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, BARRACKS_TYPE, VIKING),
      ...BARRACKS_AT,
      owner: SEAT,
    });
    spawnMen(sim, SURVIVORS, SPEARMAN);
    spawnMen(sim, workers);
    if (!garrison) spawnMen(sim, 1, WOMAN_FIELDS);
    sim.step();
    seatEconomy(sim, 'standard');
    for (let i = 0; i < dead; i++) recordHumanDeath(sim.world, SEAT, false);
    return { sim, men: soldiers(sim), barracks: entityOfBuilding(sim, BARRACKS_TYPE) };
  }

  function called(sim: Simulation, ctx = ctxOf(sim, LATE_TICK)): (Entity | null)[] {
    const commands = retrades(demobilizeSoldiers(sim.world, ctx, SEAT, BUILDER));
    return commands.map((c) => ('entity' in c ? c.entity : null));
  }

  /** Put `soldier` on the first task of a map program of the seat's. */
  function claimForTask(sim: Simulation, soldier: Entity): void {
    sim.world.add(sim.world.create(), MapAiState, {
      player: SEAT,
      defaultPosition: null,
      defaultDefend: null,
      conditions: [],
      tasks: [],
      soldiers: [{ entity: soldier, task: 0, onDefault: false }],
      groups: [],
      houses: [],
    });
  }

  const working = (sim: Simulation): number =>
    ownedSettlers(sim.world, SEAT).filter((e) => !sim.world.has(e, Female)).length - soldiers(sim).length;

  it('sends back as many soldiers as it lacks workers, though its barracks stands', () => {
    for (const workers of [0, 1, WORKING_MEN_MIN]) {
      const { sim, men } = stricken(workers);
      expect(called(sim), `${workers} workers`).toEqual(men.slice(0, WORKING_MEN_MIN - workers));
    }
  });

  it('sends back no more than the civilians it lost, so a small start keeps its garrison', () => {
    for (const dead of [0, 2]) {
      const { sim, men } = stricken(1, { dead });
      recordHumanDeath(sim.world, SEAT, true);
      expect(called(sim), `${dead} dead`).toEqual(men.slice(0, dead));
    }
  });

  it('leaves the men in a fight or on a map task where they are', () => {
    const { sim, men } = stricken(WORKING_MEN_MIN - 1);
    const [fighter, tasked, next] = men;
    if (fighter === undefined || tasked === undefined || next === undefined) throw new Error('setup: men');
    sim.world.add(fighter, AttackOrder, { target: next });
    expect(called(sim)).toEqual([tasked]);
    claimForTask(sim, tasked);
    expect(called(sim)).toEqual([next]);
  });

  it('counts a school pupil as a worker and a recruit in drill as none', () => {
    const { sim, men, barracks } = stricken(WORKING_MEN_MIN);
    const worker = ownedSettlers(sim.world, SEAT).find((e) => sim.world.get(e, Settler).jobType === CIVILIST);
    if (worker === undefined) throw new Error('setup: a worker');
    const order = { house: barracks, drillTicksLeft: 100, enrolled: 0, seated: false };
    sim.world.add(worker, TrainingOrder, { ...order, lesson: { kind: 'job', typeId: BUILDER } });
    expect(called(sim)).toEqual([]);
    sim.world.add(worker, TrainingOrder, order);
    expect(called(sim)).toEqual(men.slice(0, 1));
  });

  it('does so on a seat a map program scripts, whose start soldiers stay', () => {
    const { sim, men } = stricken(0);
    const mapAiScript: MapAiScript = [
      {
        player: SEAT,
        allDisabled: false,
        computerDisabled: false,
        disabledComputerModules: [],
        conditions: [],
        tasks: [],
      },
    ];
    expect(called(sim, { ...ctxOf(sim, LATE_TICK), mapAiScript })).toEqual(men.slice(0, WORKING_MEN_MIN));

    const start = startSeat();
    spawnMen(start, WORKING_MEN_MIN);
    start.step();
    expect(called(start, { ...ctxOf(start, start.tick), mapAiScript })).toEqual([]);
  });

  it('keeps its soldiers while a raid is on it, and in a garrison without a woman', () => {
    const { sim } = stricken(0);
    const carrier = aiControlEntity(sim.world, SEAT);
    if (carrier === null) throw new Error('setup: no computer carrier');
    const { military } = sim.world.get(carrier, ComputerStrategy);
    sim.world.mut(carrier, ComputerStrategy).military = {
      ...military,
      challenger: null,
      posture: 'defend',
      evidence: ['underAttack'],
    };
    expect(called(sim)).toEqual([]);
    expect(called(stricken(0, { garrison: true }).sim)).toEqual([]);
  });

  it('takes the recruit still waiting for his weapon first and nobody on the march', () => {
    const { sim, men, barracks } = stricken(WORKING_MEN_MIN - 1);
    const [marcher, next, ...rest] = men;
    const recruit = rest.at(-1);
    if (marcher === undefined || next === undefined || recruit === undefined) throw new Error('setup: men');
    for (const e of men) {
      if (e === recruit) continue;
      sim.world.add(e, Equipment, {
        weapon: { goodType: SPEAR, degreeOfUse: fx.fromInt(0) },
        armor: null,
        boots: null,
        tool: null,
        misc: [],
      });
    }
    sim.world.add(recruit, AssistantRecruit, { intent: 'trainSpear', armed: false, barracks });
    expect(called(sim)).toEqual([recruit]);

    sim.world.destroy(recruit);
    sim.world.add(barracks, WaveMarch, {
      target: barracks,
      gatherAt: null,
      since: 0,
      firstArrival: null,
      men: [marcher],
      catapults: [],
    });
    expect(called(sim)).toEqual([next]);
  });

  it('takes a tower archer only when no other soldier is left', () => {
    const { sim, men } = stricken(WORKING_MEN_MIN - 1);
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, TOWER_TYPE, VIKING),
      ...TOWER_AT,
      owner: SEAT,
    });
    sim.step();
    const tower = entityOfBuilding(sim, TOWER_TYPE);
    const [archer, other, ...rest] = men;
    if (archer === undefined || other === undefined) throw new Error('setup: men');
    setSettlerJob(sim.world, archer, BOWMAN);
    sim.world.add(archer, JobAssignment, { workplace: tower });
    expect(towerPostFor(sim.world, ctxOf(sim), archer)).toBe(tower);
    expect(called(sim)).toEqual([other]);
    for (const e of [other, ...rest]) sim.world.destroy(e);
    expect(called(sim)).toEqual([archer]);
  });

  it('rebuilds with them and never drafts its last workers back', () => {
    const { sim } = stricken(0);
    sim.run(SETTLE_TICKS);
    expect(working(sim)).toBe(WORKING_MEN_MIN);
    for (let tick = 0; tick < REBUILD_TICKS; tick++) {
      sim.step();
      expect(working(sim)).toBe(WORKING_MEN_MIN);
    }
  });
});
