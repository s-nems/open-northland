import { MAP_AI_TICKS_PER_SECOND, type MapAiCondition, parseContentSet } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import {
  Building,
  createMissionState,
  MAP_AI_TICK_NEVER,
  type MapAiConditionRecord,
  recordContact,
  recordHumanDeath,
  recordPlayerAttack,
  Settler,
  Stockpile,
  setAiExternalFlag,
  setDiplomacyStance,
} from '../../../src/components/index.js';
import { CommandQueue } from '../../../src/core/command-queue.js';
import { PersonalNames } from '../../../src/core/personal-names.js';
import type { Entity } from '../../../src/ecs/world.js';
import { EventBuffer, Rng, Simulation, TICKS_PER_SECOND } from '../../../src/index.js';
import type { SystemContext } from '../../../src/systems/index.js';
import {
  conditionActive,
  conditionsBySlot,
  freshConditionRecord,
  recheckConditions,
} from '../../../src/systems/map-ai/conditions.js';
import { ANY_PLAYER, CONDITION_ALWAYS, CONDITION_NEVER } from '../../../src/systems/map-ai/index.js';
import { aiContent } from '../../fixtures/ai-content.js';
import { placing } from '../../fixtures/buildings.js';
import { withLooks } from '../../fixtures/content/looks.js';
import { grassNodeMap } from '../../fixtures/terrain.js';

/** Every condition kind of a seat's program, judged the way the original judges it. */

const VIKING = 1;
const SEAT = 2;
const FOE = 3;
const FRIEND = 4;
const HQ_TYPE = 1;
/** A house with a construction cost, so an under-construction placement stays a site. */
const HOME_TYPE = 2;
const SPEARMAN = 32;
const CIVILIST = 6;
const WOOD = 1;
const MAP = 64;
const POINT = { x: 30, y: 30 };

function aiSim(content = aiContent()): Simulation {
  return new Simulation({ seed: 1, content, map: grassNodeMap(MAP, MAP) });
}

function ctxAt(sim: Simulation, tick: number): SystemContext {
  return {
    content: sim.content,
    rng: new Rng(1),
    names: new PersonalNames(1, []),
    tick,
    events: new EventBuffer(),
    commands: new CommandQueue(),
    ...(sim.terrain !== undefined ? { terrain: sim.terrain } : {}),
  };
}

function spawn(sim: Simulation, at: { x: number; y: number }, jobType: number, owner: number): Entity {
  const before = new Set(sim.world.query(Settler));
  sim.enqueueSetup({ kind: 'spawnSettler', jobType, x: at.x, y: at.y, tribe: VIKING, owner });
  sim.step();
  const spawned = [...sim.world.query(Settler)].find((e) => !before.has(e));
  if (spawned === undefined) throw new Error('setup: the spawn was refused');
  return spawned;
}

function place(
  sim: Simulation,
  at: { x: number; y: number },
  owner: number,
  buildingType = HQ_TYPE,
  underConstruction = false,
): Entity {
  const before = new Set(sim.world.query(Building));
  sim.enqueueSetup({
    kind: 'placeBuilding',
    ...placing(sim.content, buildingType, VIKING),
    x: at.x,
    y: at.y,
    owner,
    underConstruction,
  });
  sim.step();
  const placed = [...sim.world.query(Building)].find((e) => !before.has(e));
  if (placed === undefined) throw new Error('setup: the placement was refused');
  return placed;
}

/** Judge `defs` at `tick` on turn `turn` over fresh records and hand the records back. */
function judge(
  sim: Simulation,
  defs: readonly MapAiCondition[],
  tick = 0,
  turn = 0,
  records?: (MapAiConditionRecord | null)[],
): (MapAiConditionRecord | null)[] {
  const bySlot = conditionsBySlot(defs);
  const state = records ?? bySlot.map((d) => (d === null ? null : freshConditionRecord()));
  recheckConditions(sim.world, ctxAt(sim, tick), SEAT, bySlot, state, turn);
  return state;
}

function active(records: readonly (MapAiConditionRecord | null)[], slot: number): boolean {
  return records[slot]?.active ?? false;
}

describe('ai program conditions - the fixed references', () => {
  it("counts a program's times in the simulation's own ticks", () => {
    expect(MAP_AI_TICKS_PER_SECOND).toBe(TICKS_PER_SECOND);
  });

  it('reads 100000 as always, 100001 and any slot past the table as never', () => {
    expect(conditionActive([], CONDITION_ALWAYS)).toBe(true);
    expect(conditionActive([], CONDITION_NEVER)).toBe(false);
    expect(conditionActive([], 100)).toBe(false);
    expect(conditionActive([{ active: true, activatedTick: 0, deactivatedTick: MAP_AI_TICK_NEVER }], 0)).toBe(
      true,
    );
  });

  it('keeps the first declaration of a slot, as the loader refuses a slot already set', () => {
    const bySlot = conditionsBySlot([
      { kind: 'true', slot: 3 },
      { kind: 'onExternal', slot: 3, raised: true },
    ]);
    expect(bySlot).toEqual([null, null, null, { kind: 'true', slot: 3 }]);
  });
});

describe('ai program conditions - the simple kinds', () => {
  it('True holds at once, OnTime from its tick on, and OnExternal reads the script flag', () => {
    const sim = aiSim();
    const defs: MapAiCondition[] = [
      { kind: 'true', slot: 0 },
      { kind: 'onTime', slot: 1, ticks: 720 },
      { kind: 'onExternal', slot: 2, raised: false },
    ];
    let records = judge(sim, defs, 719);
    expect([0, 1, 2].map((s) => active(records, s))).toEqual([true, false, false]);
    setAiExternalFlag(sim.world, SEAT, 2, true);
    records = judge(sim, defs, 720, 12, records);
    expect([0, 1, 2].map((s) => active(records, s))).toEqual([true, true, true]);
    setAiExternalFlag(sim.world, SEAT, 2, false);
    records = judge(sim, defs, 721, 13, records);
    expect(active(records, 2)).toBe(false);
  });

  it('a sticky slot never falls back; a non-sticky one does', () => {
    const sim = aiSim();
    const defs: MapAiCondition[] = [
      { kind: 'onNumberOfSoldiers', slot: 0, sticky: true, count: 1, player: SEAT },
      { kind: 'onNumberOfSoldiers', slot: 1, sticky: false, count: 1, player: SEAT },
    ];
    const soldier = spawn(sim, POINT, SPEARMAN, SEAT);
    let records = judge(sim, defs, 100);
    expect([0, 1].map((s) => active(records, s))).toEqual([true, true]);
    expect(records[0]?.activatedTick).toBe(100);
    sim.world.destroy(soldier);
    records = judge(sim, defs, 200, 1, records);
    expect([0, 1].map((s) => active(records, s))).toEqual([true, false]);
    expect(records[1]?.deactivatedTick).toBe(200);
  });

  it('OnConditions combines slots: all of, any of, not the one, either of two', () => {
    const sim = aiSim();
    const defs: MapAiCondition[] = [
      { kind: 'true', slot: 0 },
      { kind: 'onExternal', slot: 1, raised: false },
      { kind: 'onConditions', slot: 2, sticky: false, mode: 1, slots: [0, 1] },
      { kind: 'onConditions', slot: 3, sticky: false, mode: 2, slots: [1, 0] },
      { kind: 'onConditions', slot: 4, sticky: false, mode: 3, slots: [1] },
      { kind: 'onConditions', slot: 5, sticky: false, mode: 4, slots: [0, 1] },
      { kind: 'onConditions', slot: 6, sticky: false, mode: 1, slots: [CONDITION_ALWAYS, 0] },
      { kind: 'onConditions', slot: 7, sticky: false, mode: 1, slots: [CONDITION_NEVER] },
      { kind: 'onConditions', slot: 8, sticky: false, mode: 9, slots: [0] },
    ];
    const records = judge(sim, defs);
    expect([2, 3, 4, 5, 6, 7, 8].map((s) => active(records, s))).toEqual([
      false,
      true,
      true,
      true,
      true,
      false,
      false,
    ]);
  });

  it('settles a chain of slots within one turn, walking the passes until nothing changes', () => {
    const sim = aiSim();
    const defs: MapAiCondition[] = [
      { kind: 'onConditions', slot: 0, sticky: false, mode: 1, slots: [1] },
      { kind: 'onConditions', slot: 1, sticky: false, mode: 1, slots: [2] },
      { kind: 'true', slot: 2 },
    ];
    expect(active(judge(sim, defs), 0)).toBe(true);
  });

  it('OnConditionChangeDelayed counts from the source’s change, and never before one', () => {
    const sim = aiSim();
    const defs: MapAiCondition[] = [
      { kind: 'onExternal', slot: 0, raised: false },
      {
        kind: 'onConditionChangeDelayed',
        slot: 1,
        sticky: false,
        source: 0,
        onActivation: true,
        delayTicks: 60,
      },
      {
        kind: 'onConditionChangeDelayed',
        slot: 2,
        sticky: false,
        source: 0,
        onActivation: false,
        delayTicks: 60,
      },
    ];
    let records = judge(sim, defs, 0);
    expect([1, 2].map((s) => active(records, s))).toEqual([false, false]);
    setAiExternalFlag(sim.world, SEAT, 0, true);
    records = judge(sim, defs, 100, 1, records);
    expect(active(records, 1)).toBe(false);
    records = judge(sim, defs, 160, 2, records);
    expect(active(records, 1)).toBe(true);
    setAiExternalFlag(sim.world, SEAT, 0, false);
    records = judge(sim, defs, 200, 3, records);
    records = judge(sim, defs, 260, 4, records);
    expect([1, 2].map((s) => active(records, s))).toEqual([true, true]);
  });

  it('OnTimer waits its delay, then holds and rests by turns', () => {
    const sim = aiSim();
    const defs: MapAiCondition[] = [
      { kind: 'onTimer', slot: 0, delayTicks: 100, activeTicks: 50, inactiveTicks: 30 },
    ];
    let records = judge(sim, defs, 100);
    expect(active(records, 0)).toBe(false);
    records = judge(sim, defs, 101, 1, records);
    expect(active(records, 0)).toBe(true);
    records = judge(sim, defs, 150, 2, records);
    expect(active(records, 0)).toBe(true);
    records = judge(sim, defs, 151, 3, records);
    expect(active(records, 0)).toBe(false);
    records = judge(sim, defs, 181, 4, records);
    expect(active(records, 0)).toBe(false);
    records = judge(sim, defs, 182, 5, records);
    expect(active(records, 0)).toBe(true);
  });
});

describe('ai program conditions - the world-reading kinds', () => {
  it('OnDiplomacyChange, OnPlayerSeen and OnPlayerDead read the player tables', () => {
    const sim = aiSim();
    const defs: MapAiCondition[] = [
      { kind: 'onDiplomacyChange', slot: 0, sticky: false, from: SEAT, to: FOE, state: 3 },
      { kind: 'onPlayerSeen', slot: 1, sticky: false, seer: SEAT, seen: FOE },
      { kind: 'onPlayerDead', slot: 2, player: FOE },
    ];
    const foe = spawn(sim, POINT, CIVILIST, FOE);
    setDiplomacyStance(sim.world, SEAT, FOE, 'neutral');
    let records = judge(sim, defs, 800);
    expect([0, 1, 2].map((s) => active(records, s))).toEqual([false, false, false]);
    setDiplomacyStance(sim.world, SEAT, FOE, 'enemy');
    recordContact(sim.world, SEAT, FOE);
    sim.world.destroy(foe);
    records = judge(sim, defs, 801, 1, records);
    expect([0, 1, 2].map((s) => active(records, s))).toEqual([true, true, true]);
    // Not judged in the first minute: the slot stays as it was.
    expect(active(judge(sim, defs, 720), 2)).toBe(false);
  });

  it('OnCreatureInRange skips the seat’s own men, narrows to enemies and soldiers, and stops short of the range', () => {
    const sim = aiSim();
    const anyone = (
      slot: number,
      over: Partial<Extract<MapAiCondition, { kind: 'onCreatureInRange' }>>,
    ): MapAiCondition => ({
      kind: 'onCreatureInRange',
      slot,
      sticky: false,
      ...POINT,
      range: 10,
      player: ANY_PLAYER,
      enemiesOnly: false,
      soldiersOnly: false,
      ...over,
    });
    const defs: MapAiCondition[] = [
      anyone(0, {}),
      anyone(1, { enemiesOnly: true }),
      anyone(2, { soldiersOnly: true }),
      anyone(3, { player: FRIEND }),
      anyone(4, { player: SEAT }),
      anyone(5, { range: 5 }),
    ];
    setDiplomacyStance(sim.world, SEAT, FOE, 'enemy');
    setDiplomacyStance(sim.world, SEAT, FRIEND, 'friend');
    spawn(sim, { x: POINT.x + 6, y: POINT.y }, SPEARMAN, SEAT);
    expect([0, 1, 2, 3, 4, 5].map((s) => active(judge(sim, defs), s))).toEqual([
      false,
      false,
      false,
      false,
      true,
      false,
    ]);
    spawn(sim, { x: POINT.x + 8, y: POINT.y }, CIVILIST, FRIEND);
    expect([0, 1, 2, 3].map((s) => active(judge(sim, defs), s))).toEqual([true, false, false, true]);
    spawn(sim, { x: POINT.x + 9, y: POINT.y }, SPEARMAN, FOE);
    expect([1, 2].map((s) => active(judge(sim, defs), s))).toEqual([true, true]);
  });

  it('OnHouseInRange reads type, finish and owner, and skips the seat’s own houses for player 20', () => {
    const sim = aiSim();
    const houses = (
      slot: number,
      over: Partial<Extract<MapAiCondition, { kind: 'onHouseInRange' }>>,
    ): MapAiCondition => ({
      kind: 'onHouseInRange',
      slot,
      sticky: false,
      ...POINT,
      range: 12,
      player: ANY_PLAYER,
      enemiesOnly: false,
      houseType: 0,
      finishedOnly: false,
      ...over,
    });
    const defs: MapAiCondition[] = [
      houses(0, {}),
      houses(1, { player: SEAT }),
      houses(2, { enemiesOnly: true }),
      houses(3, { houseType: HQ_TYPE }),
      houses(4, { finishedOnly: true }),
    ];
    setDiplomacyStance(sim.world, SEAT, FOE, 'enemy');
    place(sim, { x: POINT.x + 4, y: POINT.y }, SEAT);
    expect([0, 1, 2, 3, 4].map((s) => active(judge(sim, defs), s))).toEqual([
      false,
      true,
      false,
      false,
      false,
    ]);
    place(sim, { x: POINT.x - 6, y: POINT.y }, FOE, HOME_TYPE, true);
    expect([0, 2, 3, 4].map((s) => active(judge(sim, defs), s))).toEqual([true, true, false, false]);
  });

  it('rechecks a range scan every tenth turn only', () => {
    const sim = aiSim();
    const defs: MapAiCondition[] = [
      {
        kind: 'onCreatureInRange',
        slot: 0,
        sticky: false,
        ...POINT,
        range: 10,
        player: ANY_PLAYER,
        enemiesOnly: false,
        soldiersOnly: false,
      },
      { kind: 'onForceInRange', slot: 1, sticky: false, ...POINT, range: 10, ownPct: 100 },
    ];
    setDiplomacyStance(sim.world, SEAT, FOE, 'enemy');
    const records = judge(sim, defs, 0, 0);
    expect(active(records, 1)).toBe(true);
    spawn(sim, POINT, SPEARMAN, FOE);
    judge(sim, defs, 100, 3, records);
    expect([0, 1].map((s) => active(records, s))).toEqual([false, true]);
    judge(sim, defs, 200, 10, records);
    expect([0, 1].map((s) => active(records, s))).toEqual([true, false]);
  });
});

describe('ai program conditions - the kinds of the format’s own', () => {
  it('OnPlayerAttacked reads the attacked-by mark one way only, and holds from then on', () => {
    const sim = aiSim();
    const defs: MapAiCondition[] = [
      { kind: 'onPlayerAttacked', slot: 0, victim: SEAT, attacker: FOE },
      { kind: 'onPlayerAttacked', slot: 1, victim: FOE, attacker: SEAT },
    ];
    let records = judge(sim, defs);
    expect([0, 1].map((s) => active(records, s))).toEqual([false, false]);
    recordPlayerAttack(sim.world, SEAT, FOE);
    records = judge(sim, defs, 100, 1, records);
    expect([0, 1].map((s) => active(records, s))).toEqual([true, false]);
  });

  it('OnGoods, OnPopulation and OnCasualties read the seat’s own stock, people and tally', () => {
    const sim = aiSim();
    const defs: MapAiCondition[] = [
      { kind: 'onGoods', slot: 0, sticky: false, player: SEAT, good: WOOD, amount: 30 },
      { kind: 'onGoods', slot: 1, sticky: false, player: FOE, good: WOOD, amount: 30 },
      { kind: 'onPopulation', slot: 2, sticky: false, player: SEAT, count: 2 },
      { kind: 'onCasualties', slot: 3, sticky: false, player: SEAT, tally: 'soldiersDied', count: 1 },
      { kind: 'onCasualties', slot: 4, sticky: false, player: SEAT, tally: 'humansDied', count: 2 },
      { kind: 'onCasualties', slot: 5, sticky: false, player: SEAT, tally: 'humansKilled', count: 1 },
    ];
    const hq = place(sim, POINT, SEAT);
    spawn(sim, POINT, CIVILIST, SEAT);
    let records = judge(sim, defs);
    expect([0, 1, 2, 3, 4, 5].map((s) => active(records, s))).toEqual([
      false,
      false,
      false,
      false,
      false,
      false,
    ]);
    sim.world.mut(hq, Stockpile).amounts.set(WOOD, 30);
    spawn(sim, POINT, CIVILIST, SEAT);
    recordHumanDeath(sim.world, SEAT, true);
    records = judge(sim, defs, 100, 1, records);
    expect([0, 1, 2, 3, 4, 5].map((s) => active(records, s))).toEqual([
      true,
      false,
      true,
      true,
      false,
      false,
    ]);
  });

  it('OnCounter compares a script counter, and waits while the script has not loaded', () => {
    const sim = aiSim();
    const defs: MapAiCondition[] = [
      { kind: 'onCounter', slot: 0, sticky: false, counter: 0, comparison: 'atLeast', value: -2 },
      { kind: 'onCounter', slot: 1, sticky: false, counter: 1, comparison: 'equal', value: 4 },
      { kind: 'onCounter', slot: 2, sticky: false, counter: 1, comparison: 'atMost', value: 3 },
    ];
    let records = judge(sim, defs);
    expect([0, 1, 2].map((s) => active(records, s))).toEqual([false, false, false]);
    createMissionState(sim.world, 0, [], [-2, 4]);
    records = judge(sim, defs, 100, 1, records);
    expect([0, 1, 2].map((s) => active(records, s))).toEqual([true, true, false]);
  });

  it('OnDefenceless holds while the seat owns no standing building that can raise defence mode', () => {
    // The home stands in for a tower: a type that can raise defence mode, whose site stays one.
    const base = aiContent();
    const sim = aiSim(
      parseContentSet(
        withLooks({
          ...base,
          buildings: base.buildings.map((b) =>
            b.typeId === HOME_TYPE ? { ...b, canEnableDefenceMode: true } : b,
          ),
        }),
      ),
    );
    const defs: MapAiCondition[] = [
      { kind: 'onDefenceless', slot: 0, sticky: false, player: SEAT },
      { kind: 'onDefenceless', slot: 1, sticky: false, player: FOE },
    ];
    place(sim, POINT, SEAT);
    place(sim, { x: POINT.x + 12, y: POINT.y }, FOE, HOME_TYPE);
    place(sim, { x: POINT.x - 12, y: POINT.y }, SEAT, HOME_TYPE, true);
    expect([0, 1].map((s) => active(judge(sim, defs), s))).toEqual([true, false]);
    place(sim, { x: POINT.x, y: POINT.y + 12 }, SEAT, HOME_TYPE);
    expect(active(judge(sim, defs), 0)).toBe(false);
  });

  it('OnEnemyNearBuildings holds while an enemy of the seat stands within the range of its buildings', () => {
    const sim = aiSim();
    const near = (slot: number, soldiersOnly: boolean): MapAiCondition => ({
      kind: 'onEnemyNearBuildings',
      slot,
      sticky: false,
      player: SEAT,
      range: 8,
      soldiersOnly,
    });
    const defs = [near(0, false), near(1, true)];
    setDiplomacyStance(sim.world, SEAT, FOE, 'enemy');
    setDiplomacyStance(sim.world, SEAT, FRIEND, 'friend');
    place(sim, POINT, SEAT);
    // Only what does not count: the seat's own soldier, a friend's soldier, an enemy past the range.
    spawn(sim, { x: POINT.x + 6, y: POINT.y }, SPEARMAN, SEAT);
    spawn(sim, { x: POINT.x - 6, y: POINT.y }, SPEARMAN, FRIEND);
    spawn(sim, { x: POINT.x + 20, y: POINT.y }, SPEARMAN, FOE);
    expect([0, 1].map((s) => active(judge(sim, defs), s))).toEqual([false, false]);
    spawn(sim, { x: POINT.x, y: POINT.y + 6 }, CIVILIST, FOE);
    expect([0, 1].map((s) => active(judge(sim, defs), s))).toEqual([true, false]);
    spawn(sim, { x: POINT.x, y: POINT.y - 6 }, SPEARMAN, FOE);
    expect([0, 1].map((s) => active(judge(sim, defs), s))).toEqual([true, true]);
    // Judged on the range scans' turns alone.
    expect([0, 1].map((s) => active(judge(sim, defs, 100, 3), s))).toEqual([false, false]);
  });

  it('OnRandomTime draws its tick once from the seeded generator, both bounds included, and holds from it on', () => {
    const sim = aiSim();
    const defs: MapAiCondition[] = [
      { kind: 'onRandomTime', slot: 0, minTicks: 100, maxTicks: 200 },
      { kind: 'onRandomTime', slot: 1, minTicks: 50, maxTicks: 50 },
    ];
    const records = judge(sim, defs);
    const drawn = records[0]?.drawnTick;
    if (drawn === undefined) throw new Error('the random time drew no tick');
    const twin = new Rng(1);
    expect(drawn).toBe(100 + twin.int(101));
    expect(records[1]?.drawnTick).toBe(50 + twin.int(1));
    expect([0, 1].map((s) => active(records, s))).toEqual([false, false]);
    judge(sim, defs, drawn - 1, 1, records);
    expect(active(records, 0)).toBe(false);
    judge(sim, defs, drawn, 2, records);
    expect([0, 1].map((s) => active(records, s))).toEqual([true, true]);
    expect(records[0]?.drawnTick).toBe(drawn);
  });

  it('OnForceInRange weighs the seat’s soldiers in the range against its enemies’ soldiers there', () => {
    const sim = aiSim();
    const force = (slot: number, ownPct: number): MapAiCondition => ({
      kind: 'onForceInRange',
      slot,
      sticky: false,
      ...POINT,
      range: 10,
      ownPct,
    });
    const defs = [force(0, 100), force(1, 50)];
    setDiplomacyStance(sim.world, SEAT, FOE, 'enemy');
    setDiplomacyStance(sim.world, SEAT, FRIEND, 'friend');
    // Nobody there, then only what does not count: a friend's soldier, an enemy civilian, an enemy
    // soldier past the range.
    expect([0, 1].map((s) => active(judge(sim, defs), s))).toEqual([true, true]);
    spawn(sim, { x: POINT.x + 2, y: POINT.y }, SPEARMAN, FRIEND);
    spawn(sim, { x: POINT.x + 3, y: POINT.y }, CIVILIST, FOE);
    spawn(sim, { x: POINT.x + 20, y: POINT.y }, SPEARMAN, FOE);
    expect([0, 1].map((s) => active(judge(sim, defs), s))).toEqual([true, true]);
    spawn(sim, { x: POINT.x - 2, y: POINT.y }, SPEARMAN, FOE);
    spawn(sim, { x: POINT.x - 4, y: POINT.y }, SPEARMAN, FOE);
    expect([0, 1].map((s) => active(judge(sim, defs), s))).toEqual([false, false]);
    spawn(sim, { x: POINT.x + 4, y: POINT.y }, SPEARMAN, SEAT);
    expect([0, 1].map((s) => active(judge(sim, defs), s))).toEqual([false, true]);
    spawn(sim, { x: POINT.x + 5, y: POINT.y }, SPEARMAN, SEAT);
    expect([0, 1].map((s) => active(judge(sim, defs), s))).toEqual([true, true]);
  });
});
