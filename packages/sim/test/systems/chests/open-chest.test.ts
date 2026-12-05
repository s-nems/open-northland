import { parseContentSet } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import {
  Age,
  addCurrentAtomic,
  Building,
  Chest,
  CurrentAtomic,
  DeferredOrder,
  Equipment,
  OpenChestOrder,
  OpenedChest,
  OrderQueue,
  Owner,
  Person,
  Position,
  Settler,
  Stockpile,
  setPlayerPlacementTribes,
  technologyDiscovered,
  Vehicle,
} from '../../../src/components/index.js';
import type { SimEvent } from '../../../src/core/events.js';
import { fx } from '../../../src/core/fixed.js';
import type { Entity } from '../../../src/ecs/world.js';
import { exportSaveGame, playerCommand, restoreSimulation, Simulation } from '../../../src/index.js';
import { nodeOfPosition } from '../../../src/nav/halfcell.js';
import {
  createChest,
  jobCanOpenChest,
  OPEN_CHEST_ATOMIC_ID,
  resolveChestReward,
} from '../../../src/systems/chests/index.js';
import { resourceBlockedCells } from '../../../src/systems/footprint/index.js';
import { playedJobOf } from '../../../src/systems/readviews/index.js';
import { withLooks } from '../../fixtures/content/looks.js';
import { testContent } from '../../fixtures/content.js';
import { personFields, type SpawnedPerson } from '../../fixtures/settler.js';
import { grassCellMap } from '../../fixtures/terrain.js';

/**
 * Opening a chest: the ordered settler walks to the chest's work cell, plays the open-chest clip, and the
 * chest's contents land - goods on the ground, a paper in the owner's list, settlers at the chest. The
 * contents table is keyed by the chest type a map authors on the placement.
 */

const P0 = 0;
const VIKING = 1;
const WOODCUTTER = 1;
const CIVILIST = 6;
const HERO = 45;
const HERO_PROFESSION = 42;
/** Hatschi, the hero the fixture plays as {@link HERO}: the hero profession with his hero beside it. */
const HATSCHI = { jobType: HERO_PROFESSION, hero: 4 } as const;
const SMALL_FOOD_POTION = 14; // fixture good `potion_food_small`
const SIMPLE_FOOD = 3;
const SHOES = 8;

/** The fixture's `viking_eat` clip: 5 ticks, not interruptible. */
const EAT_ATOMIC = 10;
const EAT_TICKS = 5;

const POTION_CHEST = 1;
const FOOD_CHEST = 20;
const SHOES_CHEST = 26;
const ANY_HOUSE_CHEST = 50;
const CIVILISTS_CHEST = 92;
const CATAPULT_CHEST = 91;
/** The fixture's catapult vehicle type (`vehicletypes.ini` 5). */
const CATAPULT = 5;
const UNKNOWN_CHEST = 40;
const SMITHY_REWARD = 70;
const SMITH = 13;
const SMITHY_LEVEL_2 = 32;
const LONG_SWORD = 42;
const LONG_BOW = 38;
const SWORDSMEN_CHEST = 94;
const SOLDIER = 31;
const SWORDSMAN_LONG = 35;
const LONG_SWORD_WEAPON = 8;
/** The fixture's catchable cow: an owned one is an orderable `Settler` that is no person. */
const COW_TRIBE = 13;

function fresh(): Simulation {
  return new Simulation({ seed: 7, content: testContent(), map: grassCellMap(16, 16) });
}

function workshopSim(): Simulation {
  const base = testContent();
  const content = parseContentSet(
    withLooks({
      ...base,
      goods: [...base.goods, { typeId: LONG_SWORD, id: 'sword_long', weight: 1 }],
      buildings: [...base.buildings, { typeId: SMITHY_LEVEL_2, id: 'work_smithy_01', kind: 'workplace' }],
      tribes: base.tribes.map((tribe) =>
        tribe.typeId !== VIKING
          ? tribe
          : {
              ...tribe,
              technology: { houses: [] },
              jobEnables: [...tribe.jobEnables, { jobType: SMITH, kind: 'good', targetId: LONG_SWORD }],
              jobRequirements: [
                ...tribe.jobRequirements,
                {
                  requirement: 'need',
                  target: 'job',
                  targetId: SMITH,
                  amount: 1,
                  experienceTypes: [1],
                },
              ],
            },
      ),
    }),
  );
  return new Simulation({ seed: 7, content, map: grassCellMap(16, 16) });
}

/** The fixture plus the long-sword class: the soldier it plays, its weapon good, and the `weapons.ini`
 *  record joining them. */
function swordsmenSim(): Simulation {
  const base = testContent();
  const content = parseContentSet({
    ...base,
    goods: [...base.goods, { typeId: LONG_SWORD, id: 'sword_long', equip: { category: 'weapon' } }],
    jobs: [
      ...base.jobs,
      { typeId: SWORDSMAN_LONG, id: 'soldier_sword_long', plays: { profession: SOLDIER, armed: true } },
    ],
    weapons: [
      ...base.weapons,
      {
        typeId: LONG_SWORD_WEAPON,
        id: 'long_sword',
        tribeType: VIKING,
        mainType: 3,
        goodType: LONG_SWORD,
        jobType: SWORDSMAN_LONG,
        minRange: 1,
        maxRange: 2,
        damage: { '0': 3800 },
      },
    ],
  });
  return new Simulation({ seed: 7, content, map: grassCellMap(16, 16) });
}

function spawn(sim: Simulation, who: SpawnedPerson, x: number, y: number, player = P0): Entity {
  sim.enqueueSetup({ kind: 'spawnSettler', ...personFields(who), x, y, tribe: VIKING, owner: player });
  sim.step();
  return [...sim.world.query(Settler)].sort((a, b) => a - b).at(-1) as Entity;
}

function blockedCells(sim: Simulation): number {
  const terrain = sim.terrain;
  if (terrain === undefined) throw new Error('a mapped sim');
  return resourceBlockedCells(sim.world, terrain).size;
}

function looseGoods(sim: Simulation, good: number): number {
  let total = 0;
  for (const e of sim.world.query(Stockpile, Position)) {
    if (sim.world.has(e, Building) || sim.world.has(e, Vehicle)) continue;
    total += sim.world.get(e, Stockpile).amounts.get(good) ?? 0;
  }
  return total;
}

/** Step until the chest is open (or the budget runs out); returns the events of every tick stepped. */
function stepUntilOpened(sim: Simulation, chest: Entity, budget = 400): SimEvent[] {
  const events: SimEvent[] = [];
  for (let t = 0; t < budget && sim.world.has(chest, Chest); t++) {
    sim.step();
    events.push(...sim.events.current());
  }
  return events;
}

describe('chest contents', () => {
  it('resolves the table through the content slugs, per chest kind', () => {
    const content = testContent();
    expect(resolveChestReward(content, 'wooden', POTION_CHEST)).toEqual({
      kind: 'goods',
      goodType: SMALL_FOOD_POTION,
      amount: 1,
      spillFrom: 'southEast',
    });
    expect(resolveChestReward(content, 'magical', POTION_CHEST)).toEqual({
      kind: 'goods',
      goodType: SMALL_FOOD_POTION,
      amount: 3,
      spillFrom: 'southEast',
    });
    expect(resolveChestReward(content, 'wooden', ANY_HOUSE_CHEST)).toEqual({
      kind: 'paper',
      paper: { kind: 'placeAny', param: 0 },
    });
    expect(resolveChestReward(content, 'wooden', CIVILISTS_CHEST)).toEqual({
      kind: 'settlers',
      jobType: CIVILIST,
      count: 3,
    });
    // A workshop reward whose house the fixture lacks, and an unassigned type, open empty.
    expect(resolveChestReward(content, 'wooden', SMITHY_REWARD)).toEqual({ kind: 'nothing' });
    expect(resolveChestReward(content, 'wooden', UNKNOWN_CHEST)).toEqual({ kind: 'nothing' });
  });

  it('a wooden chest takes any trade, a magical one the hero (or druid) only', () => {
    const content = testContent();
    expect(jobCanOpenChest(content, WOODCUTTER, 'wooden')).toBe(true);
    expect(jobCanOpenChest(content, null, 'wooden')).toBe(true);
    expect(jobCanOpenChest(content, WOODCUTTER, 'magical')).toBe(false);
    expect(jobCanOpenChest(content, HERO, 'magical')).toBe(true);
  });
});

describe('the openChest order', () => {
  it('walks the settler to the chest, plays the open-chest clip, and heaps the goods beside it', () => {
    const sim = fresh();
    const chest = createChest(sim.world, sim.content, { kind: 'wooden', contents: FOOD_CHEST, x: 16, y: 16 });
    expect(blockedCells(sim)).toBe(1); // the stand-in footprint: its own cell
    const opener = spawn(sim, WOODCUTTER, 6, 6);
    sim.enqueue(playerCommand(P0, { kind: 'openChest', entity: opener, chest }));
    sim.step();
    expect(sim.world.has(opener, OpenChestOrder)).toBe(true);
    let sawClip = false;
    const events: SimEvent[] = [];
    for (let t = 0; t < 400 && sim.world.has(chest, Chest); t++) {
      sim.step();
      events.push(...sim.events.current());
      if (sim.world.tryGet(opener, CurrentAtomic)?.atomicId === OPEN_CHEST_ATOMIC_ID) sawClip = true;
    }
    expect(sawClip).toBe(true);
    expect(sim.world.isAlive(chest)).toBe(true);
    expect(sim.world.has(chest, Chest)).toBe(false);
    expect(sim.world.has(chest, OpenedChest)).toBe(true);
    expect(sim.world.has(opener, OpenChestOrder)).toBe(false);
    expect(blockedCells(sim)).toBe(0); // the cell is free again
    expect(looseGoods(sim, SIMPLE_FOOD)).toBe(30);
    const heapNodes = [...sim.world.query(Stockpile, Position)].map((e) => {
      const at = sim.world.get(e, Position);
      return nodeOfPosition(at.x, at.y);
    });
    expect(heapNodes).not.toContainEqual({ hx: 16, hy: 16 }); // beside the open chest, not on it
    expect(events.find((e) => e.kind === 'chestOpened')).toEqual({
      kind: 'chestOpened',
      chest,
      chestKind: 'wooden',
      player: P0,
      at: { hx: 16, hy: 16 },
    });
    // The opener stood on a work cell next to the chest, never on it.
    const p = sim.world.get(opener, Position);
    expect(nodeOfPosition(p.x, p.y)).not.toEqual({ hx: 16, hy: 16 });
    expect(sim.checkInvariants()).toEqual([]);
  });

  it('a paper chest puts the paper in the opener player’s list and announces it', () => {
    const sim = fresh();
    const chest = createChest(sim.world, sim.content, {
      kind: 'magical',
      contents: ANY_HOUSE_CHEST,
      x: 10,
      y: 10,
    });
    const hero = spawn(sim, HATSCHI, 6, 6);
    sim.enqueue(playerCommand(P0, { kind: 'openChest', entity: hero, chest }));
    const events = stepUntilOpened(sim, chest);
    expect(sim.world.isAlive(chest)).toBe(true);
    expect(sim.world.has(chest, OpenedChest)).toBe(true);
    expect(sim.papers(P0)).toEqual([{ kind: 'placeAny', param: 0 }]);
    expect(events.find((e) => e.kind === 'paperFound')).toEqual({
      kind: 'paperFound',
      player: P0,
      paper: { kind: 'placeAny', param: 0 },
      chest,
      at: { hx: 10, hy: 10 },
    });
  });

  it('a settlers chest stands up three civilians for the opener’s player, of its own people', () => {
    const sim = fresh();
    const chest = createChest(sim.world, sim.content, {
      kind: 'wooden',
      contents: CIVILISTS_CHEST,
      x: 10,
      y: 10,
    });
    const opener = spawn(sim, WOODCUTTER, 6, 6);
    sim.enqueue(playerCommand(P0, { kind: 'openChest', entity: opener, chest }));
    stepUntilOpened(sim, chest);
    const settlers = [...sim.world.query(Settler)];
    expect(settlers).toHaveLength(4);
    const recruits = settlers.filter((e) => e !== opener);
    for (const e of recruits) {
      expect(sim.world.get(e, Settler)).toMatchObject({ jobType: CIVILIST, membership: 'seat' });
      expect(sim.world.get(e, Owner).player).toBe(P0);
    }
    expect(sim.checkInvariants()).toEqual([]);
  });

  it('human rewards use each recipient’s home nation even when a Viking hero opens them', () => {
    for (const contents of [CIVILISTS_CHEST, 93, SWORDSMEN_CHEST, 95, SMITHY_REWARD]) {
      const base = workshopSim().content;
      const home = base.tribes.find((tribe) => tribe.typeId === VIKING);
      if (home === undefined) throw new Error('fixture needs a home nation');
      const content = parseContentSet(
        withLooks({
          ...base,
          tribes: [
            ...base.tribes.filter((tribe) => tribe.typeId !== 2),
            { ...home, typeId: 2, id: 'frank' },
            { ...home, typeId: 3, id: 'byzantine' },
          ],
          goods: [
            ...base.goods,
            { typeId: LONG_SWORD, id: 'sword_long', equip: { category: 'weapon' } },
            { typeId: LONG_BOW, id: 'bow_long', equip: { category: 'weapon' } },
          ],
          jobs: [...base.jobs, { typeId: 9, id: 'woman' }],
        }),
      );
      const sim = new Simulation({ seed: 7, content, map: grassCellMap(16, 16) });
      for (const [player, tribe] of [
        [0, 2],
        [1, 3],
      ] as const) {
        setPlayerPlacementTribes(sim.world, sim.content, player, [tribe]);
        const opener = spawn(sim, HATSCHI, 6, 6, player);
        const before = new Set(sim.world.query(Settler));
        const chest = createChest(sim.world, sim.content, { kind: 'magical', contents, x: 10, y: 10 });
        sim.enqueue(playerCommand(player, { kind: 'openChest', entity: opener, chest }));
        stepUntilOpened(sim, chest);
        const recruits = [...sim.world.query(Settler)].filter((e) => !before.has(e));
        expect(
          recruits,
          `contents ${contents}, player ${player}, closed ${sim.world.has(chest, Chest)}`,
        ).toHaveLength(contents === SMITHY_REWARD ? 1 : 3);
        for (const recruit of recruits) {
          expect(sim.world.get(recruit, Settler).tribe).toBe(tribe);
          expect(sim.world.get(recruit, Owner).player).toBe(player);
        }
        if (contents === SMITHY_REWARD) {
          expect(technologyDiscovered(sim.world, player, tribe, 'job', SMITH)).toBe(true);
          expect(technologyDiscovered(sim.world, player, tribe, 'good', LONG_SWORD)).toBe(true);
        }
      }
    }
  });

  it('a soldiers chest stands up three soldiers holding long swords, played as long swordsmen', () => {
    const sim = swordsmenSim();
    const chest = createChest(sim.world, sim.content, {
      kind: 'wooden',
      contents: SWORDSMEN_CHEST,
      x: 10,
      y: 10,
    });
    const opener = spawn(sim, WOODCUTTER, 6, 6);
    sim.enqueue(playerCommand(P0, { kind: 'openChest', entity: opener, chest }));
    stepUntilOpened(sim, chest);
    const recruits = [...sim.world.query(Settler)].filter((e) => e !== opener);
    expect(recruits).toHaveLength(3);
    for (const e of recruits) {
      expect(sim.world.get(e, Settler).jobType).toBe(SOLDIER);
      expect(playedJobOf(sim.world, sim.content, e)).toBe(SWORDSMAN_LONG);
      expect(sim.world.get(e, Equipment).weapon).toEqual({
        goodType: LONG_SWORD,
        degreeOfUse: fx.fromInt(0),
      });
    }
    expect(sim.checkInvariants()).toEqual([]);
  });

  it('the catapult chest stands a catapult on the chest for the opener’s player and tribe', () => {
    const sim = fresh();
    const chest = createChest(sim.world, sim.content, {
      kind: 'wooden',
      contents: CATAPULT_CHEST,
      x: 10,
      y: 10,
    });
    const opener = spawn(sim, WOODCUTTER, 6, 6);
    sim.enqueue(playerCommand(P0, { kind: 'openChest', entity: opener, chest }));
    stepUntilOpened(sim, chest);
    const vehicles = [...sim.world.query(Vehicle)];
    expect(vehicles).toHaveLength(1);
    const [catapult] = vehicles;
    if (catapult === undefined) throw new Error('unreachable');
    expect(sim.world.get(catapult, Vehicle)).toMatchObject({ vehicleType: CATAPULT, tribe: VIKING });
    expect(sim.world.get(catapult, Owner).player).toBe(P0);
    const p = sim.world.get(catapult, Position);
    expect(nodeOfPosition(p.x, p.y)).toEqual({ hx: 10, hy: 10 });
    expect(sim.checkInvariants()).toEqual([]);
  });

  it('a workshop reward permanently enables its Viking trade and products', () => {
    const sim = workshopSim();
    expect(sim.unlockStatus('job', SMITH, VIKING, P0).enabled).toBe(false);
    expect(sim.unlockStatus('good', LONG_SWORD, VIKING, P0).enabled).toBe(false);
    const chest = createChest(sim.world, sim.content, {
      kind: 'wooden',
      contents: SMITHY_REWARD,
      x: 10,
      y: 10,
    });
    const opener = spawn(sim, WOODCUTTER, 6, 6);
    sim.enqueue(playerCommand(P0, { kind: 'openChest', entity: opener, chest }));
    stepUntilOpened(sim, chest);

    expect(sim.papers(P0)).toEqual([{ kind: 'placeStockedHouse', param: SMITHY_LEVEL_2 }]);
    expect(technologyDiscovered(sim.world, P0, VIKING, 'job', SMITH)).toBe(true);
    expect(technologyDiscovered(sim.world, P0, VIKING, 'good', LONG_SWORD)).toBe(true);
    const smith = [...sim.world.query(Settler)].find(
      (entity) => entity !== opener && sim.world.get(entity, Settler).jobType === SMITH,
    );
    if (smith === undefined) throw new Error('workshop reward did not spawn its smith');
    expect(sim.world.get(smith, Owner).player).toBe(P0);
    sim.world.destroy(smith);
    expect(sim.unlockStatus('job', SMITH, VIKING, P0).enabled).toBe(true);
    expect(sim.unlockStatus('good', LONG_SWORD, VIKING, P0).enabled).toBe(true);

    const restored = restoreSimulation(exportSaveGame(sim), {
      content: sim.content,
      map: grassCellMap(16, 16),
    });
    expect(restored.unlockStatus('job', SMITH, VIKING, P0).enabled).toBe(true);
    expect(restored.unlockStatus('good', LONG_SWORD, VIKING, P0).enabled).toBe(true);
  });

  it('under a paper ban a workshop reward still stands up its trade, without the paper', () => {
    const sim = workshopSim();
    sim.enqueueSetup({ kind: 'setPapersEnabled', enabled: false });
    const chest = createChest(sim.world, sim.content, {
      kind: 'wooden',
      contents: SMITHY_REWARD,
      x: 10,
      y: 10,
    });
    const opener = spawn(sim, WOODCUTTER, 6, 6);
    sim.enqueue(playerCommand(P0, { kind: 'openChest', entity: opener, chest }));
    const events = stepUntilOpened(sim, chest);

    expect(sim.world.has(chest, OpenedChest)).toBe(true);
    expect(sim.papers(P0)).toEqual([]);
    expect(events.some((e) => e.kind === 'paperFound')).toBe(false);
    expect(technologyDiscovered(sim.world, P0, VIKING, 'job', SMITH)).toBe(true);
    expect([...sim.world.query(Settler)].some((e) => sim.world.get(e, Settler).jobType === SMITH)).toBe(true);
  });

  it('a magical chest refuses a plain trade, and a child refuses any chest', () => {
    const sim = fresh();
    const magical = createChest(sim.world, sim.content, {
      kind: 'magical',
      contents: SHOES_CHEST,
      x: 10,
      y: 10,
    });
    const wooden = createChest(sim.world, sim.content, {
      kind: 'wooden',
      contents: SHOES_CHEST,
      x: 20,
      y: 10,
    });
    const woodcutter = spawn(sim, WOODCUTTER, 6, 6);
    const child = spawn(sim, WOODCUTTER, 6, 12);
    sim.world.add(child, Age, { ticks: 0, asOf: null, stage: 'child' });
    sim.enqueue(playerCommand(P0, { kind: 'openChest', entity: woodcutter, chest: magical }));
    sim.enqueue(playerCommand(P0, { kind: 'openChest', entity: child, chest: wooden }));
    sim.step();
    expect(sim.world.has(woodcutter, OpenChestOrder)).toBe(false);
    expect(sim.world.has(child, OpenChestOrder)).toBe(false);
    for (let t = 0; t < 60; t++) sim.step();
    expect(sim.world.isAlive(magical)).toBe(true);
    expect(sim.world.isAlive(wooden)).toBe(true);
    expect(looseGoods(sim, SHOES)).toBe(0);
  });

  it('owned livestock is no opener, and a fight order or a trade change drops the walk', () => {
    const sim = fresh();
    const chest = createChest(sim.world, sim.content, {
      kind: 'wooden',
      contents: SHOES_CHEST,
      x: 10,
      y: 10,
    });
    sim.enqueueSetup({ kind: 'spawnAnimalHerd', tribe: COW_TRIBE, x: 20, y: 20, count: 1 });
    sim.step();
    const cow = [...sim.world.query(Settler)].find((e) => !sim.world.has(e, Person)) as Entity;
    sim.world.add(cow, Owner, { player: P0 });
    const woodcutter = spawn(sim, WOODCUTTER, 26, 26);
    const enemy = spawn(sim, WOODCUTTER, 26, 6, 1);
    sim.enqueue(playerCommand(P0, { kind: 'openChest', entity: cow, chest }));
    sim.enqueue(playerCommand(P0, { kind: 'openChest', entity: woodcutter, chest }));
    sim.step();
    expect(sim.world.has(cow, OpenChestOrder)).toBe(false);
    expect(sim.world.has(woodcutter, OpenChestOrder)).toBe(true);
    sim.enqueue(playerCommand(P0, { kind: 'attackUnit', entity: woodcutter, target: enemy }));
    sim.step();
    expect(sim.world.has(woodcutter, OpenChestOrder)).toBe(false);
    sim.enqueue(playerCommand(P0, { kind: 'openChest', entity: woodcutter, chest }));
    sim.step();
    expect(sim.world.has(woodcutter, OpenChestOrder)).toBe(true);
    sim.enqueue(playerCommand(P0, { kind: 'setJob', entity: woodcutter, jobType: CIVILIST }));
    sim.step();
    expect(sim.world.has(woodcutter, OpenChestOrder)).toBe(false);
    expect(sim.world.isAlive(chest)).toBe(true);
  });

  it('two settlers sent to one chest: the second finds it gone and returns to autonomy', () => {
    const sim = fresh();
    const chest = createChest(sim.world, sim.content, {
      kind: 'wooden',
      contents: SHOES_CHEST,
      x: 10,
      y: 10,
    });
    const near = spawn(sim, WOODCUTTER, 6, 8);
    const far = spawn(sim, WOODCUTTER, 26, 26);
    sim.enqueue(playerCommand(P0, { kind: 'openChest', entity: near, chest }));
    sim.enqueue(playerCommand(P0, { kind: 'openChest', entity: far, chest }));
    stepUntilOpened(sim, chest);
    expect(looseGoods(sim, SHOES)).toBe(6);
    for (let t = 0; t < 200; t++) sim.step();
    expect(sim.world.has(far, OpenChestOrder)).toBe(false);
    expect([...sim.world.query(Chest)]).toEqual([]);
    expect(looseGoods(sim, SHOES)).toBe(6); // opened once
  });

  it('a Shift-queued chest is opened once the one ahead is open, and a gone one is skipped', () => {
    const sim = fresh();
    const first = createChest(sim.world, sim.content, { kind: 'wooden', contents: FOOD_CHEST, x: 10, y: 10 });
    const taken = createChest(sim.world, sim.content, { kind: 'wooden', contents: SHOES_CHEST, x: 6, y: 20 });
    const second = createChest(sim.world, sim.content, {
      kind: 'wooden',
      contents: SHOES_CHEST,
      x: 20,
      y: 20,
    });
    const opener = spawn(sim, WOODCUTTER, 6, 8);
    const other = spawn(sim, WOODCUTTER, 6, 22);
    sim.enqueue(playerCommand(P0, { kind: 'openChest', entity: opener, chest: first }));
    sim.enqueue(playerCommand(P0, { kind: 'openChest', entity: opener, chest: taken, queued: true }));
    sim.enqueue(playerCommand(P0, { kind: 'openChest', entity: opener, chest: second, queued: true }));
    sim.enqueue(playerCommand(P0, { kind: 'openChest', entity: other, chest: taken }));
    sim.step();
    expect(sim.world.get(opener, OpenChestOrder).chest).toBe(first);
    expect(sim.world.get(opener, OrderQueue).orders.map((o) => o.kind)).toEqual(['openChest', 'openChest']);

    stepUntilOpened(sim, first);
    expect(sim.world.has(taken, Chest)).toBe(false); // the other settler beat the opener to it
    expect(sim.world.has(second, Chest)).toBe(true);
    stepUntilOpened(sim, second);
    expect([...sim.world.query(Chest)]).toEqual([]);
    expect(looseGoods(sim, SIMPLE_FOOD)).toBe(30);
    const heapNodes = [...sim.world.query(Stockpile, Position)].map((e) => {
      const at = sim.world.get(e, Position);
      return nodeOfPosition(at.x, at.y);
    });
    expect(heapNodes).not.toContainEqual({ hx: 16, hy: 16 }); // beside the open chest, not on it
    expect(looseGoods(sim, SHOES)).toBe(12); // the taken chest's and the second's
    expect(sim.world.has(opener, OrderQueue)).toBe(false);
    expect(sim.checkInvariants()).toEqual([]);
  });

  it('parks behind a meal and re-dispatches the tick the meal ends; a fresh walk order supersedes it', () => {
    const sim = fresh();
    const chest = createChest(sim.world, sim.content, {
      kind: 'wooden',
      contents: SHOES_CHEST,
      x: 10,
      y: 10,
    });
    const opener = spawn(sim, WOODCUTTER, 6, 6);
    addCurrentAtomic(sim.world, opener, {
      atomicId: EAT_ATOMIC,
      duration: EAT_TICKS,
      effect: { kind: 'idle' },
      targetEntity: null,
      targetTile: null,
    });
    sim.enqueue(playerCommand(P0, { kind: 'openChest', entity: opener, chest }));
    sim.step();
    expect(sim.world.has(opener, OpenChestOrder)).toBe(false); // parked, not started
    expect(sim.world.get(opener, DeferredOrder).command.kind).toBe('openChest');
    sim.run(EAT_TICKS - 1);
    expect(sim.world.has(opener, DeferredOrder)).toBe(false);
    expect(sim.world.has(opener, OpenChestOrder)).toBe(true); // re-dispatched as the meal ended

    // A walk order ends the chest errand: the settler goes where it was sent and the chest stands.
    sim.enqueue(playerCommand(P0, { kind: 'moveUnit', entity: opener, x: 4, y: 4 }));
    sim.step();
    expect(sim.world.has(opener, OpenChestOrder)).toBe(false);
    for (let t = 0; t < 200; t++) sim.step();
    expect(sim.world.isAlive(chest)).toBe(true);
  });

  it('a chest of a type the table does not know opens empty, and the order still retires', () => {
    const sim = fresh();
    const chest = createChest(sim.world, sim.content, {
      kind: 'wooden',
      contents: UNKNOWN_CHEST,
      x: 10,
      y: 10,
    });
    const opener = spawn(sim, WOODCUTTER, 6, 6);
    sim.enqueue(playerCommand(P0, { kind: 'openChest', entity: opener, chest }));
    stepUntilOpened(sim, chest);
    expect(sim.world.isAlive(chest)).toBe(true);
    expect(sim.world.has(chest, OpenedChest)).toBe(true);
    expect(sim.papers(P0)).toEqual([]);
    expect([...sim.world.query(Settler)]).toHaveLength(1);
  });
});
