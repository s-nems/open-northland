import { describe, expect, it } from 'vitest';
import {
  AnimalForm,
  BonePile,
  Equipment,
  Health,
  MISC_EQUIP_SLOTS,
  MissionObjectId,
  Monster,
  MoveGoal,
  NameIdentity,
  Owner,
  PathFollow,
  PathRequest,
  Person,
  Position,
  Settler,
  SettlerNeeds,
  SettlerProgress,
  Stance,
  StashedPerson,
  Stockpile,
} from '../../../../src/components/index.js';
import { isAnimalForm } from '../../../../src/components/shapeshift.js';
import type { Entity } from '../../../../src/ecs/world.js';
import {
  exportSaveGame,
  fx,
  parseSaveGame,
  playerCommand,
  restoreSimulation,
} from '../../../../src/index.js';
import { nodeOfPosition } from '../../../../src/nav/halfcell.js';
import { needLevels, turnAnimalIntoPerson, turnPersonIntoAnimal } from '../../../../src/systems/index.js';
import type { MissionPass } from '../../../../src/systems/missions/pass.js';
import { handAnimalsToPlayer } from '../../../../src/systems/missions/results/ownership.js';
import {
  turnScriptedAnimalsIntoHumans,
  turnScriptedHumansIntoAnimals,
} from '../../../../src/systems/missions/results/shapeshift.js';
import { missionAnimals, missionGroupGone, missionHumans } from '../../../../src/systems/missions/targets.js';
import { animalHitpoints, MILITARY_MODE } from '../../../../src/systems/readviews/index.js';
import { entityNode } from '../../../../src/systems/spatial/nodes.js';
import { armedContent, armSoldier } from '../../../fixtures/content/armed.js';
import { testContent } from '../../../fixtures/content.js';
import { ctxOf } from '../../../fixtures/context.js';
import { grassNodeMap } from '../../../fixtures/terrain.js';
import { MAP_NODES, scriptedSim, spawn, VIKING, WOLF } from '../support.js';

const OWNER = 0;
const ACTOR = 61;
const SOLDIER = 31;
const CIVILIST = 6;
const WOODCUTTER = 1;
const SWORD = 9;
const MAIL = 18;
const EXPERIENCE = 123;

type Sim = ReturnType<typeof scriptedSim>;

function passOf(sim: Sim): MissionPass {
  return {
    world: sim.world,
    ctx: ctxOf(sim),
    script: { missions: [] },
    records: [],
    counters: [],
    movedPlaces: [],
    clock: 0,
    report: () => {},
    reportFailed: () => {},
    checking: new Set(),
    halted: false,
  };
}

function placed(): { readonly sim: Sim; readonly actors: Entity[] } {
  const sim = scriptedSim([], testContent());
  const at = { hx: 20, hy: 20 };
  const at2 = { hx: 24, hy: 20 };
  spawn(sim, { player: OWNER, job: SOLDIER, missionId: ACTOR, at });
  spawn(sim, { player: OWNER, job: CIVILIST, stage: 'child', missionId: ACTOR, at: at2 });
  spawn(sim, { player: OWNER, job: WOODCUTTER, at: { hx: 28, hy: 20 } });
  sim.run(1);
  return { sim, actors: [...sim.world.query(Settler)].sort((a, b) => a - b) };
}

function dress(sim: Sim, e: Entity): void {
  sim.world.add(e, NameIdentity, { pool: 'test', name: 'Bryn' });
  sim.world.add(e, Equipment, {
    boots: null,
    tool: null,
    weapon: { goodType: SWORD, degreeOfUse: fx.fromInt(0) },
    armor: { goodType: MAIL, degreeOfUse: fx.fromInt(0) },
    misc: Array.from({ length: MISC_EQUIP_SLOTS }, () => null),
  });
  sim.world.mut(e, SettlerProgress).experience.set(EXPERIENCE, fx.fromInt(3));
  sim.world.mut(e, Health).hitpoints = 321;
}

function heaps(sim: Sim): Map<number, number> {
  const out = new Map<number, number>();
  for (const e of sim.world.query(Stockpile)) {
    if (sim.world.has(e, Owner)) continue;
    for (const [good, amount] of sim.world.get(e, Stockpile).amounts) {
      out.set(good, (out.get(good) ?? 0) + amount);
    }
  }
  return out;
}

describe('turning people into animals by script', () => {
  it('keeps the entity id and owner, swaps the person for an animal body, and stashes the person', () => {
    const { sim, actors } = placed();
    const [adult, child] = actors;
    if (adult === undefined || child === undefined) throw new Error('unplaced');
    dress(sim, adult);
    const beforeHealth = { ...sim.world.get(adult, Health) };
    const beforeNeeds = { ...sim.world.get(adult, SettlerNeeds) };
    sim.world.add(adult, MissionObjectId, { id: ACTOR });

    turnScriptedHumansIntoAnimals(passOf(sim), {
      opcode: 'TurnHumansIntoAnimals',
      humanId: ACTOR,
      tribe: WOLF,
    });

    expect(isAnimalForm(sim.world, adult)).toBe(true);
    expect(sim.world.has(adult, Person)).toBe(false);
    expect(sim.world.get(adult, AnimalForm).name).toEqual({ pool: 'test', name: 'Bryn' });
    expect(sim.world.has(adult, Stance)).toBe(true);
    expect(sim.world.get(adult, Owner).player).toBe(OWNER);
    expect(sim.world.get(adult, Settler)).toMatchObject({ tribe: WOLF, jobType: null });
    // A scripted animal handover leaves an animal-form person with their own seat.
    handAnimalsToPlayer(passOf(sim), {
      opcode: 'ChangeAnimalPlayerIdInArea',
      player: OWNER,
      tribe: VIKING,
      point: { hx: 20, hy: 20 },
      range: 4,
      amount: 1,
      otherPlayer: 1,
    });
    expect(sim.world.get(adult, Owner).player).toBe(OWNER);
    expect(sim.world.get(adult, MissionObjectId).id).toBe(ACTOR);
    expect(sim.world.get(adult, Stance).mode).toBe(MILITARY_MODE.DEFEND);
    expect(sim.world.get(adult, Health)).toEqual({
      hitpoints: animalHitpoints(sim.content, WOLF),
      max: animalHitpoints(sim.content, WOLF),
    });
    expect(sim.world.get(adult, StashedPerson).settler).toMatchObject({
      tribe: 1,
      jobType: SOLDIER,
    });
    expect(sim.world.get(adult, StashedPerson).name).toEqual({ pool: 'test', name: 'Bryn' });
    expect(sim.world.get(adult, StashedPerson).progress.experience.get(EXPERIENCE)).toBe(fx.fromInt(3));
    expect(sim.world.get(adult, StashedPerson).needs).toMatchObject({
      hunger: beforeNeeds.hunger,
      fatigue: beforeNeeds.fatigue,
      piety: beforeNeeds.piety,
      enjoyment: beforeNeeds.enjoyment,
      asOf: beforeNeeds.asOf,
      drain: 'none',
    });
    expect(sim.world.get(adult, StashedPerson).needs.drainPct).toBeUndefined();
    expect(sim.world.get(adult, StashedPerson).needsDrain).toBe(beforeNeeds.drain);
    expect(sim.world.get(adult, StashedPerson).health).toEqual(beforeHealth);
    expect(sim.world.has(child, Person)).toBe(true);
    expect(sim.world.has(child, AnimalForm)).toBe(false);

    // Mission groups: the human group still lives through the animal form and the animal group holds it.
    expect(missionGroupGone(sim.world, 'human', ACTOR)).toBe(false);
    expect(missionHumans(sim.world, ACTOR)).toContain(adult);
    expect(missionAnimals(sim.world, ACTOR)).toEqual([]);

    // A second forward line skips the already transformed entity; the reverse line restores the person.
    turnScriptedHumansIntoAnimals(passOf(sim), {
      opcode: 'TurnHumansIntoAnimals',
      humanId: ACTOR,
      tribe: WOLF,
    });
    expect(isAnimalForm(sim.world, adult)).toBe(true);
    turnScriptedAnimalsIntoHumans(passOf(sim), { opcode: 'TurnAnimalsIntoHumans', humanId: ACTOR });
    expect(sim.world.has(adult, Person)).toBe(true);
    expect(sim.world.has(adult, AnimalForm)).toBe(false);
    expect(sim.world.has(adult, StashedPerson)).toBe(false);
    expect(sim.world.get(adult, Settler).jobType).toBe(SOLDIER);
    expect(sim.world.get(adult, NameIdentity)).toEqual({ pool: 'test', name: 'Bryn' });
    expect(sim.world.get(adult, Health)).toEqual(beforeHealth);
    expect(sim.world.get(adult, SettlerProgress).experience.get(EXPERIENCE)).toBe(fx.fromInt(3));
    expect(sim.world.get(adult, Equipment).weapon?.goodType).toBe(SWORD);
  });

  it('freezes the stashed needs while an animal and returns the soldier stance to the current node', () => {
    const sim = scriptedSim([], testContent());
    spawn(sim, { player: OWNER, job: SOLDIER, missionId: ACTOR, at: { hx: 20, hy: 20 } });
    sim.run(1);
    const [adult] = sim.world.query(Settler);
    if (adult === undefined) throw new Error('unplaced');
    const before = needLevels(sim.world.get(adult, SettlerNeeds), sim.tick - 1);
    const beforeDrain = sim.world.get(adult, SettlerNeeds).drain;
    const terrain = sim.terrain;
    if (terrain === undefined) throw new Error('expected terrain');
    expect(turnPersonIntoAnimal(sim.world, ctxOf(sim), adult, WOLF)).toBe(true);
    expect(sim.world.get(adult, StashedPerson).needs.drain).toBe('none');
    expect(sim.world.get(adult, StashedPerson).needsDrain).toBe(beforeDrain);
    const start = nodeOfPosition(sim.world.get(adult, Position).x, sim.world.get(adult, Position).y);

    sim.run(500);
    expect(needLevels(sim.world.get(adult, StashedPerson).needs, sim.tick)).toEqual(before);

    sim.enqueue(playerCommand(OWNER, { kind: 'moveUnit', entity: adult, x: 30, y: 20 }));
    for (let i = 0; i < 40; i++) sim.step();
    const moved = nodeOfPosition(sim.world.get(adult, Position).x, sim.world.get(adult, Position).y);
    expect(moved.hx).toBeGreaterThan(start.hx);
    expect(needLevels(sim.world.get(adult, StashedPerson).needs, sim.tick)).toEqual(before);

    expect(turnAnimalIntoPerson(sim.world, ctxOf(sim), adult)).toBe(true);
    const restored = sim.world.get(adult, SettlerNeeds);
    expect(restored.drain).toBe(beforeDrain);
    expect(restored.asOf).toBe(sim.tick - 1);
    expect(needLevels(restored, sim.tick - 1)).toEqual(before);
    const anchor = sim.world.get(adult, Stance).anchorCell;
    expect(anchor).toBe(entityNode(sim.world, terrain, adult));
    expect(anchor).toBe(terrain.nodeAt(moved.hx, moved.hy));
    expect(anchor).not.toBe(terrain.nodeAt(start.hx, start.hy));
  });

  it('refuses a species without an adult hit point pool, such as a decorative butterfly', () => {
    const sim = scriptedSim([], testContent());
    spawn(sim, { player: OWNER, job: CIVILIST, missionId: ACTOR });
    sim.run(1);
    const [adult] = sim.world.query(Settler);
    if (adult === undefined) throw new Error('unplaced');
    turnScriptedHumansIntoAnimals(passOf(sim), {
      opcode: 'TurnHumansIntoAnimals',
      humanId: ACTOR,
      tribe: 15,
    });
    expect(sim.world.has(adult, Person)).toBe(true);
    expect(sim.world.has(adult, AnimalForm)).toBe(false);
    expect(sim.world.has(adult, StashedPerson)).toBe(false);
  });

  it('turns a person into a monster of a placeable species and back', () => {
    const sim = scriptedSim([], testContent());
    spawn(sim, { player: OWNER, job: SOLDIER, missionId: ACTOR });
    sim.run(1);
    const [adult] = sim.world.query(Settler);
    if (adult === undefined) throw new Error('unplaced');
    const beforeHealth = { ...sim.world.get(adult, Health) };
    turnScriptedHumansIntoAnimals(passOf(sim), {
      opcode: 'TurnHumansIntoAnimals',
      humanId: ACTOR,
      tribe: 1, // the test content's monster species
      monster: true,
    });
    expect(sim.world.has(adult, AnimalForm)).toBe(true);
    expect(sim.world.has(adult, Monster)).toBe(true);
    expect(sim.world.get(adult, Monster).species).toBe(1);
    expect(sim.world.has(adult, Person)).toBe(true);
    expect(sim.world.get(adult, Settler)).toEqual({ tribe: 16, jobType: null });
    expect(missionHumans(sim.world, ACTOR)).toContain(adult);
    expect(missionAnimals(sim.world, ACTOR)).toEqual([]);
    expect(missionGroupGone(sim.world, 'human', ACTOR)).toBe(false);
    turnScriptedAnimalsIntoHumans(passOf(sim), { opcode: 'TurnAnimalsIntoHumans', humanId: ACTOR });
    expect(sim.world.has(adult, AnimalForm)).toBe(false);
    expect(sim.world.has(adult, Monster)).toBe(false);
    expect(sim.world.has(adult, Person)).toBe(true);
    expect(sim.world.get(adult, Settler).tribe).toBe(VIKING);
    expect(sim.world.get(adult, Settler).jobType).toBe(SOLDIER);
    expect(sim.world.get(adult, Health)).toEqual(beforeHealth);
  });

  it('leaves ordinary animals and never-transformed people alone on the reverse line', () => {
    const sim = scriptedSim([], testContent());
    spawn(sim, { player: OWNER, job: SOLDIER, missionId: ACTOR });
    sim.run(1);
    const [only] = sim.world.query(Settler);
    if (only === undefined) throw new Error('unplaced');
    turnScriptedAnimalsIntoHumans(passOf(sim), { opcode: 'TurnAnimalsIntoHumans', humanId: ACTOR });
    expect(sim.world.has(only, Person)).toBe(true);
    expect(isAnimalForm(sim.world, only)).toBe(false);
  });

  it('takes only movement, attack and stance orders while in animal form', () => {
    const sim = scriptedSim([], testContent());
    spawn(sim, { player: OWNER, job: SOLDIER, missionId: ACTOR });
    spawn(sim, { player: 1, job: SOLDIER, at: { hx: 24, hy: 20 } });
    sim.run(1);
    const [soldier] = [...sim.world.query(Settler)].sort((a, b) => a - b);
    if (soldier === undefined) throw new Error('unplaced');
    turnScriptedHumansIntoAnimals(passOf(sim), {
      opcode: 'TurnHumansIntoAnimals',
      humanId: ACTOR,
      tribe: WOLF,
    });
    sim.enqueue(playerCommand(OWNER, { kind: 'setJob', entity: soldier, jobType: WOODCUTTER }));
    sim.enqueue(playerCommand(OWNER, { kind: 'setStance', entity: soldier, mode: MILITARY_MODE.ATTACK }));
    sim.step();
    expect(sim.world.get(soldier, Settler).jobType).toBeNull();
    expect(sim.world.get(soldier, Stance).mode).toBe(MILITARY_MODE.ATTACK);

    sim.enqueue(playerCommand(OWNER, { kind: 'moveUnit', entity: soldier, x: 30, y: 20 }));
    sim.step();
    expect(
      sim.world.has(soldier, MoveGoal) ||
        sim.world.has(soldier, PathRequest) ||
        sim.world.has(soldier, PathFollow),
    ).toBe(true);
  });

  it('walks on a move order and fights on attack orders like a soldier', () => {
    const sim = scriptedSim([], testContent());
    spawn(sim, { player: OWNER, job: SOLDIER, missionId: ACTOR, at: { hx: 20, hy: 20 } });
    spawn(sim, { player: 1, job: SOLDIER, at: { hx: 23, hy: 20 } });
    sim.run(1);
    const [soldier, enemy] = [...sim.world.query(Settler)].sort((a, b) => a - b);
    if (soldier === undefined || enemy === undefined) throw new Error('unplaced');
    turnScriptedHumansIntoAnimals(passOf(sim), {
      opcode: 'TurnHumansIntoAnimals',
      humanId: ACTOR,
      tribe: WOLF,
    });

    // The move order is accepted and the animal-form walker changes node.
    const start = nodeOfPosition(sim.world.get(soldier, Position).x, sim.world.get(soldier, Position).y);
    sim.enqueue(playerCommand(OWNER, { kind: 'moveUnit', entity: soldier, x: 30, y: 20 }));
    sim.step();
    for (let i = 0; i < 40; i++) sim.step();
    const moved = nodeOfPosition(sim.world.get(soldier, Position).x, sim.world.get(soldier, Position).y);
    expect(moved.hx).toBeGreaterThan(start.hx);

    // A war declaration lets the animal form strike an enemy, and the enemy strike it back.
    sim.enqueue(playerCommand(OWNER, { kind: 'declareDiplomacy', player: OWNER, other: 1, state: 'enemy' }));
    sim.enqueue(playerCommand(1, { kind: 'declareDiplomacy', player: 1, other: OWNER, state: 'enemy' }));
    sim.step();
    sim.enqueue(playerCommand(OWNER, { kind: 'attackUnit', entity: soldier, target: enemy }));
    sim.step();
    for (let i = 0; i < 60; i++) sim.step();
    expect(sim.world.get(enemy, Health).hitpoints).toBeLessThan(sim.world.get(enemy, Health).max);
  });

  it('is struck back by an enemy attack order, and the humans group ends only at its death', () => {
    const sim = scriptedSim([], armedContent());
    spawn(sim, { player: OWNER, job: SOLDIER, missionId: ACTOR, at: { hx: 20, hy: 20 } });
    spawn(sim, { player: 1, job: SOLDIER, at: { hx: 22, hy: 20 } });
    sim.run(1);
    const [soldier, enemy] = [...sim.world.query(Settler)].sort((a, b) => a - b);
    if (soldier === undefined || enemy === undefined) throw new Error('unplaced');
    turnScriptedHumansIntoAnimals(passOf(sim), {
      opcode: 'TurnHumansIntoAnimals',
      humanId: ACTOR,
      tribe: WOLF,
    });
    // The enemy is armed and well fed, so neither a missing weapon nor hunger holds its attack order.
    armSoldier(sim.world, enemy);
    sim.world.mut(enemy, SettlerNeeds).hunger = fx.fromInt(0);
    sim.enqueue(playerCommand(1, { kind: 'declareDiplomacy', player: 1, other: OWNER, state: 'enemy' }));
    sim.step();
    sim.enqueue(playerCommand(1, { kind: 'attackUnit', entity: enemy, target: soldier }));
    sim.step();
    const full = sim.world.get(soldier, Health).max;
    let lowest = full;
    for (let i = 0; i < 80 && sim.world.isAlive(soldier); i++) {
      sim.step();
      lowest = Math.min(lowest, sim.world.tryGet(soldier, Health)?.hitpoints ?? 0);
    }
    expect(lowest).toBeLessThan(full);
    // While the animal form lives, the human group is not gone and the animal group holds it.
    if (sim.world.isAlive(soldier)) {
      expect(missionGroupGone(sim.world, 'human', ACTOR)).toBe(false);
      sim.world.mut(soldier, Health).hitpoints = 0;
      sim.step();
    }
    expect(missionGroupGone(sim.world, 'human', ACTOR)).toBe(true);
  });

  it('survives a save and load round trip, including the stashed person', () => {
    const sim = scriptedSim([], testContent());
    spawn(sim, { player: OWNER, job: SOLDIER, missionId: ACTOR });
    sim.run(1);
    const [adult] = sim.world.query(Settler);
    if (adult === undefined) throw new Error('unplaced');
    dress(sim, adult);
    turnScriptedHumansIntoAnimals(passOf(sim), {
      opcode: 'TurnHumansIntoAnimals',
      humanId: ACTOR,
      tribe: WOLF,
    });
    const saved = parseSaveGame(JSON.parse(JSON.stringify(exportSaveGame(sim))));
    const copy = restoreSimulation(saved, {
      content: sim.content,
      map: grassNodeMap(MAP_NODES, MAP_NODES),
      ...(sim.missions !== undefined ? { missions: sim.missions } : {}),
    });
    expect(isAnimalForm(copy.world, adult)).toBe(true);
    expect(copy.world.has(adult, StashedPerson)).toBe(true);
    expect(copy.world.get(adult, StashedPerson).name).toEqual({ pool: 'test', name: 'Bryn' });
    turnScriptedAnimalsIntoHumans(
      {
        world: copy.world,
        ctx: ctxOf(copy),
        script: { missions: [] },
        records: [],
        counters: [],
        movedPlaces: [],
        clock: 0,
        report: () => {},
        reportFailed: () => {},
        checking: new Set(),
        halted: false,
      },
      { opcode: 'TurnAnimalsIntoHumans', humanId: ACTOR },
    );
    expect(copy.world.has(adult, Person)).toBe(true);
    expect(copy.world.get(adult, Equipment).weapon?.goodType).toBe(SWORD);
  });

  it('counts a death in animal form as the person, leaves bones and drops the stashed gear', () => {
    const sim = scriptedSim([], testContent());
    spawn(sim, { player: OWNER, job: SOLDIER, missionId: ACTOR });
    sim.run(1);
    const [adult] = sim.world.query(Settler);
    if (adult === undefined) throw new Error('unplaced');
    dress(sim, adult);
    turnScriptedHumansIntoAnimals(passOf(sim), {
      opcode: 'TurnHumansIntoAnimals',
      humanId: ACTOR,
      tribe: WOLF,
    });
    sim.world.mut(adult, Health).hitpoints = 0;
    sim.step();
    expect(sim.world.isAlive(adult)).toBe(false);
    expect(sim.world.count(BonePile)).toBe(1);
    expect(heaps(sim).get(SWORD)).toBe(1);
    expect(sim.world.count(AnimalForm)).toBe(0);
    expect(sim.world.has(adult, Position)).toBe(false);
  });
});
