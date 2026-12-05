import { type MapAiSeat, parseContentSet } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import {
  Building,
  COMPUTER_MODULE_IDS,
  type ComputerModuleId,
  Health,
  JobAssignment,
  MapAiState,
  Marriage,
  mapAiEntity,
  Owner,
  Palisade,
  Position,
  Settler,
  Stockpile,
  setSignpostNavigation,
  WALK_RANGE_NODES,
} from '../../../src/components/index.js';
import { CommandQueue } from '../../../src/core/command-queue.js';
import { aiCommand, type Command, type PlayerCommand } from '../../../src/core/commands/index.js';
import { PersonalNames } from '../../../src/core/personal-names.js';
import type { Entity } from '../../../src/ecs/world.js';
import { EventBuffer, Rng, type ScriptLandscapeType, Simulation } from '../../../src/index.js';
import type { TerrainGraph } from '../../../src/nav/terrain/index.js';
import { AI_HANDLER_ROUND_TICKS } from '../../../src/systems/ai-shared/cadence.js';
import { seatRaiders } from '../../../src/systems/ai-shared/military/defence/threat.js';
import { planSettlementDefence } from '../../../src/systems/ai-shared/military/settlement-defence.js';
import { ownedSettlers } from '../../../src/systems/ai-shared/seat-roster.js';
import {
  MAP_AI_DEFENCE_REACH_POINTS,
  MAP_AI_PEACE_ARCHERS_PER_CLASS,
  TOWER_GARRISON_ARCHERS,
  threatWatchNodes,
} from '../../../src/systems/computer-player/index.js';
import { markShortPool } from '../../../src/systems/economy/repair.js';
import type { SystemContext } from '../../../src/systems/index.js';
import { familyOrders } from '../../../src/systems/map-ai/families.js';
import {
  REBUILD_NEAR_POINTS,
  REBUILD_RADIUS_POINTS,
  REBUILD_SITE_LIMIT,
  rebuildList,
  rebuildOrders,
} from '../../../src/systems/map-ai/rebuild.js';
import {
  AI_STOCK_REFILL_LEVEL,
  holdTownGoods,
  TOWN_REPAIR_BUILDERS,
  townStaffingOrders,
} from '../../../src/systems/map-ai/town.js';
import { wallList, wallRebuildOrders } from '../../../src/systems/map-ai/walls.js';
import { aiContent } from '../../fixtures/ai-content.js';
import { nationOf, placedType, placing, typedPlacement } from '../../fixtures/buildings.js';
import { withLooks } from '../../fixtures/content/looks.js';
import { personFields, type SpawnedPerson, WOMAN_FIELDS } from '../../fixtures/settler.js';
import { grassNodeMap } from '../../fixtures/terrain.js';

/**
 * The scripted handler's town for a seat the map gave no strategic AI: its towers, the posts and homes it
 * fills, the stores it holds, the families it raises and the buildings it puts back.
 */

const VIKING = 1;
const SEAT = 2;
const FOE = 3;
const HQ_TYPE = 1;
const HOME_TYPE = 2;
const HOME_TOP_TYPE = 4;
const BAKERY_TYPE = 8;
const TOWER_TYPE = 15;
const CIVILIST = 6;
const BUILDER = 7;
const BAKER = 20;
const CARRIER = 24;
const SPEARMAN = 32;
const BOWMAN = 40;
const WOOD = 1;
const FOOD_SIMPLE = 3;
/** The baking test's slots: the wood its recipe burns and the food it makes. */
const INPUT_SLOT = 10;
const OUTPUT_SLOT = 20;
/** The tower's bow slots in the fixture. */
const TOWER_BOW_SLOTS = 4;

const WALL_ROW = 691;
const SHUT_GATE_ROW = 696;
const OPEN_GATE_ROW = 700;
const WALL_RECORD = { maxHitpoints: 100, repairPerStrike: 3, construction: [{ goodType: WOOD, amount: 1 }] };
const WALL: ScriptLandscapeType = {
  typeId: WALL_ROW,
  walk: [{ dx: 0, dy: 0 }],
  build: [],
  groups: [],
  wall: WALL_RECORD,
};
const GATE_POSTS: ScriptLandscapeType['walk'] = [
  { dx: -2, dy: 0 },
  { dx: 2, dy: 0 },
];
const SHUT_GATE: ScriptLandscapeType = {
  typeId: SHUT_GATE_ROW,
  walk: [...GATE_POSTS, { dx: -1, dy: 0 }, { dx: 0, dy: 0 }, { dx: 1, dy: 0 }],
  build: [],
  groups: [],
  wall: { ...WALL_RECORD, gate: { open: false, counterpartGfxIndex: OPEN_GATE_ROW } },
};
const OPEN_GATE: ScriptLandscapeType = {
  ...SHUT_GATE,
  typeId: OPEN_GATE_ROW,
  walk: GATE_POSTS,
  wall: { ...WALL_RECORD, gate: { open: true, counterpartGfxIndex: SHUT_GATE_ROW } },
};

const HQ = { x: 24, y: 20 };
const TOWER_A = { x: 24, y: 60 };
const TOWER_B = { x: 64, y: 60 };
const HOME = { x: 40, y: 30 };
const BAKERY = { x: 40, y: 44 };

function townSim(
  script: Partial<MapAiSeat> = {},
  running: readonly ComputerModuleId[] = [],
  content = aiContent(),
): Simulation {
  const row: MapAiSeat = {
    player: SEAT,
    allDisabled: false,
    computerDisabled: false,
    disabledComputerModules: [...COMPUTER_MODULE_IDS],
    conditions: [],
    tasks: [],
    ...script,
  };
  const map = {
    ...grassNodeMap(128, 96),
    landscapes: { types: [WALL, SHUT_GATE, OPEN_GATE], placements: [] },
  };
  const sim = new Simulation({ seed: 1, content, map, mapAiScript: [row] });
  const off = Object.fromEntries(COMPUTER_MODULE_IDS.map((id) => [id, running.includes(id)]));
  sim.enqueueSetup({ kind: 'setAiControl', player: SEAT, enabled: true, modules: off });
  return sim;
}

/** The fixture with a bakery that turns wood into food, so the workshop hold has a recipe to read. */
function bakingContent(): ReturnType<typeof aiContent> {
  const content = aiContent();
  return {
    ...content,
    buildings: content.buildings.map((b) =>
      b.typeId === BAKERY_TYPE
        ? {
            ...b,
            recipes: [
              {
                inputs: [{ goodType: WOOD, amount: 1 }],
                outputs: [{ goodType: FOOD_SIMPLE, amount: 1 }],
                ticks: 180,
              },
            ],
            stock: [
              { goodType: WOOD, capacity: INPUT_SLOT, input: false },
              { goodType: FOOD_SIMPLE, capacity: OUTPUT_SLOT, input: false },
            ],
          }
        : b,
    ),
  };
}

function ctxOf(sim: Simulation): SystemContext {
  return {
    content: sim.content,
    rng: new Rng(1),
    names: new PersonalNames(1, []),
    tick: sim.tick,
    events: new EventBuffer(),
    commands: new CommandQueue(),
    ...(sim.terrain !== undefined ? { terrain: sim.terrain } : {}),
  };
}

function terrainOf(sim: Simulation): TerrainGraph {
  if (sim.terrain === undefined) throw new Error('setup: the fixture map builds no terrain graph');
  return sim.terrain;
}

function place(sim: Simulation, buildingType: number, at: { x: number; y: number }, owner = SEAT): Entity {
  const before = new Set(sim.world.query(Building));
  sim.enqueueSetup({
    kind: 'placeBuilding',
    ...placing(sim.content, buildingType, VIKING),
    x: at.x,
    y: at.y,
    owner,
  });
  sim.step();
  const placed = [...sim.world.query(Building)].find((e) => !before.has(e));
  if (placed === undefined) throw new Error(`setup: building ${buildingType} was refused`);
  return placed;
}

function wallAt(gfxIndex: number, at: { x: number; y: number }) {
  return { kind: 'placePalisade', gfxIndex, x: at.x, y: at.y, tribe: VIKING, owner: SEAT } as const;
}

function spawn(
  sim: Simulation,
  count: number,
  at: { x: number; y: number },
  who: SpawnedPerson,
  owner = SEAT,
): Entity[] {
  const before = new Set(sim.world.query(Settler));
  for (let i = 0; i < count; i++) {
    sim.enqueueSetup({
      kind: 'spawnSettler',
      ...personFields(who),
      x: at.x + 2 * (i % 8),
      y: at.y + 2 * Math.floor(i / 8),
      tribe: VIKING,
      owner,
    });
  }
  sim.step();
  return [...sim.world.query(Settler)].filter((e) => !before.has(e));
}

function apply(sim: Simulation, commands: readonly Command[]): void {
  for (const command of commands) sim.enqueueSetup(command);
  sim.step();
}

function crewOf(sim: Simulation, tower: Entity): number {
  return [...sim.world.query(Settler, JobAssignment)].filter(
    (e) => sim.world.get(e, JobAssignment).workplace === tower,
  ).length;
}

function towerOrders(sim: Simulation): Command[] {
  return [...planSettlementDefence(sim.world, ctxOf(sim), terrainOf(sim), SEAT, false).commands];
}

function staffing(sim: Simulation): Command[] {
  const ctx = ctxOf(sim);
  const raiders = seatRaiders(sim.world, ctx, terrainOf(sim), SEAT);
  return townStaffingOrders(sim.world, ctx, terrainOf(sim), SEAT, raiders, { staff: true, house: true });
}

describe('ai program town - the towers', () => {
  it('spreads a short garrison over every tower instead of filling the first', () => {
    const sim = townSim();
    const towers = [place(sim, TOWER_TYPE, TOWER_A), place(sim, TOWER_TYPE, TOWER_B)];
    spawn(sim, 2, { x: TOWER_A.x + 6, y: TOWER_A.y }, BOWMAN);
    apply(sim, towerOrders(sim));
    expect(towers.map((t) => crewOf(sim, t))).toEqual([1, 1]);
  });

  it('keeps one archer per class in peace and leaves the rest free', () => {
    const sim = townSim();
    const tower = place(sim, TOWER_TYPE, TOWER_A);
    spawn(sim, 6, { x: TOWER_A.x + 6, y: TOWER_A.y }, BOWMAN);
    apply(sim, towerOrders(sim));
    expect(crewOf(sim, tower)).toBe(MAP_AI_PEACE_ARCHERS_PER_CLASS);
    expect(towerOrders(sim).filter((c) => c.kind === 'assignWorker')).toEqual([]);
  });

  it('fills every slot while a raider is near and sends the extra men out once he is gone', () => {
    const sim = townSim();
    const tower = place(sim, TOWER_TYPE, TOWER_A);
    // West of the tower, out of the raider's sight, so none of them is already fighting him.
    spawn(sim, 6, { x: TOWER_A.x - 20, y: TOWER_A.y }, BOWMAN);
    const [raider] = spawn(
      sim,
      1,
      { x: TOWER_A.x + threatWatchNodes(ctxOf(sim), VIKING), y: TOWER_A.y },
      SPEARMAN,
      FOE,
    );
    if (raider === undefined) throw new Error('setup: the raider spawn was refused');
    apply(sim, towerOrders(sim));
    expect(crewOf(sim, tower)).toBe(TOWER_BOW_SLOTS);

    sim.world.destroy(raider);
    for (let released = TOWER_BOW_SLOTS; released > MAP_AI_PEACE_ARCHERS_PER_CLASS; released--) {
      const orders = towerOrders(sim);
      expect(orders.filter((c) => c.kind === 'unassignWorker')).toHaveLength(1);
      apply(sim, orders);
    }
    expect(crewOf(sim, tower)).toBe(MAP_AI_PEACE_ARCHERS_PER_CLASS);
    expect(towerOrders(sim).filter((c) => c.kind === 'unassignWorker')).toEqual([]);
  });
  it('takes the extra posts a raider opens only from archers near the tower', () => {
    const sim = townSim();
    const tower = place(sim, TOWER_TYPE, TOWER_A);
    spawn(sim, 1, { x: TOWER_A.x - 6, y: TOWER_A.y }, BOWMAN);
    // A band far west of the tower: it may give the tower its peace archer, never the raid's extras.
    spawn(sim, 4, { x: TOWER_A.x - 2 * MAP_AI_DEFENCE_REACH_POINTS, y: TOWER_A.y - 20 }, BOWMAN);
    spawn(sim, 1, { x: TOWER_A.x + threatWatchNodes(ctxOf(sim), VIKING), y: TOWER_A.y }, SPEARMAN, FOE);
    apply(sim, towerOrders(sim));
    expect(crewOf(sim, tower)).toBe(MAP_AI_PEACE_ARCHERS_PER_CLASS);
  });

  it('spreads the strategic garrison round the towers, three to a tower at most', () => {
    const sim = townSim({}, ['military']);
    const towers = [place(sim, TOWER_TYPE, TOWER_A), place(sim, TOWER_TYPE, TOWER_B)];
    spawn(sim, 4, { x: TOWER_A.x + 6, y: TOWER_A.y }, BOWMAN);
    apply(sim, [...planSettlementDefence(sim.world, ctxOf(sim), terrainOf(sim), SEAT, true).commands]);
    expect(towers.map((t) => crewOf(sim, t))).toEqual([2, 2]);
    spawn(sim, 4, { x: TOWER_A.x + 6, y: TOWER_A.y + 4 }, BOWMAN);
    apply(sim, [...planSettlementDefence(sim.world, ctxOf(sim), terrainOf(sim), SEAT, true).commands]);
    expect(towers.map((t) => crewOf(sim, t))).toEqual([TOWER_GARRISON_ARCHERS, TOWER_GARRISON_ARCHERS]);
  });
});

describe('ai program town - posts, homes and stores', () => {
  it('puts one man on each trade a standing workshop employs nobody in', () => {
    const sim = townSim();
    const bakery = place(sim, BAKERY_TYPE, BAKERY);
    spawn(sim, 3, { x: BAKERY.x + 6, y: BAKERY.y }, CIVILIST);
    const posts = staffing(sim).flatMap((c) => (c.kind === 'assignWorker' ? [c] : []));
    expect(posts.map((c) => [c.building, c.jobPriority])).toEqual([
      [bakery, [BAKER]],
      [bakery, [CARRIER]],
    ]);
    apply(sim, posts);
    expect(staffing(sim).filter((c) => c.kind === 'assignWorker')).toEqual([]);
  });

  it('posts a man already in the trade before a nearer one it would retrain', () => {
    const sim = townSim();
    const bakery = place(sim, BAKERY_TYPE, BAKERY);
    const [civilian] = spawn(sim, 1, { x: BAKERY.x + 4, y: BAKERY.y }, CIVILIST);
    const [baker] = spawn(sim, 1, { x: BAKERY.x + 20, y: BAKERY.y }, BAKER);
    const posts = staffing(sim).flatMap((c) => (c.kind === 'assignWorker' ? [c] : []));
    expect(posts.map((c) => [c.entity, c.jobPriority])).toEqual([
      [baker, [BAKER]],
      [civilian, [CARRIER]],
    ]);
    expect(posts.every((c) => c.building === bakery)).toBe(true);
  });

  it('leaves the women out of the posts', () => {
    const sim = townSim();
    place(sim, BAKERY_TYPE, BAKERY);
    spawn(sim, 2, { x: BAKERY.x + 6, y: BAKERY.y }, WOMAN_FIELDS);
    expect(staffing(sim).filter((c) => c.kind === 'assignWorker')).toEqual([]);
  });

  it('leaves a workshop with an enemy fighter beside it unstaffed', () => {
    const sim = townSim();
    place(sim, BAKERY_TYPE, BAKERY);
    spawn(sim, 2, { x: BAKERY.x + 6, y: BAKERY.y }, CIVILIST);
    spawn(sim, 1, { x: BAKERY.x - 8, y: BAKERY.y }, SPEARMAN, FOE);
    expect(staffing(sim).filter((c) => c.kind === 'assignWorker')).toEqual([]);
  });

  it('turns spare men builders for a site, the builders finding it themselves', () => {
    const sim = townSim();
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, HOME_TYPE, VIKING),
      x: HOME.x,
      y: HOME.y,
      owner: SEAT,
      underConstruction: true,
    });
    spawn(sim, 2, { x: HOME.x + 6, y: HOME.y }, CIVILIST);
    const builders = staffing(sim).flatMap((c) => (c.kind === 'setJob' ? [c.jobType] : []));
    expect(builders).toEqual([BUILDER, BUILDER]);
  });

  it('turns a spare man builder for a wall site', () => {
    const sim = townSim();
    sim.enqueueSetup({ ...wallAt(WALL_ROW, HOME), underConstruction: true });
    spawn(sim, 2, { x: HOME.x + 6, y: HOME.y }, CIVILIST);
    const builders = staffing(sim).flatMap((c) => (c.kind === 'setJob' ? [c.jobType] : []));
    expect(builders).toEqual([BUILDER]);
  });

  it('keeps a craftsman at his trade when a site wants builders, drawing a plain man instead', () => {
    const sim = townSim();
    const bakery = place(sim, BAKERY_TYPE, BAKERY);
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, HOME_TYPE, VIKING),
      x: HOME.x,
      y: HOME.y,
      owner: SEAT,
      underConstruction: true,
    });
    const [baker] = spawn(sim, 1, { x: HOME.x + 4, y: HOME.y }, BAKER);
    const [civilian] = spawn(sim, 1, { x: HOME.x + 30, y: HOME.y }, CIVILIST);
    const orders = staffing(sim);
    expect(orders).toContainEqual({
      kind: 'assignWorker',
      entity: baker,
      building: bakery,
      jobPriority: [BAKER],
    });
    expect(orders).toContainEqual({ kind: 'setJob', entity: civilian, jobType: BUILDER });
  });

  it('passes over the men and women aboard a vehicle, who stand nowhere', () => {
    const sim = townSim();
    place(sim, BAKERY_TYPE, BAKERY);
    place(sim, HOME_TYPE, HOME);
    const aboard = [
      ...spawn(sim, 1, { x: BAKERY.x + 6, y: BAKERY.y }, CIVILIST),
      ...spawn(sim, 1, { x: HOME.x + 6, y: HOME.y }, WOMAN_FIELDS),
    ];
    // Boarding takes the rider's position away; the fixture content has no vehicle to board.
    for (const e of aboard) sim.world.remove(e, Position);
    expect(staffing(sim).filter((c) => c.kind === 'assignWorker' || c.kind === 'assignHouse')).toEqual([]);
  });

  it('moves a homeless woman into a home with room', () => {
    const sim = townSim();
    const home = place(sim, HOME_TYPE, HOME);
    const [woman] = spawn(sim, 1, { x: HOME.x + 6, y: HOME.y }, WOMAN_FIELDS);
    expect(staffing(sim).filter((c) => c.kind === 'assignHouse')).toEqual([
      { kind: 'assignHouse', entity: woman, house: home },
    ]);
  });

  it('passes over a man his signposts keep from the post for one they let reach it', () => {
    const sim = townSim();
    setSignpostNavigation(sim.world, true);
    const bakery = place(sim, BAKERY_TYPE, BAKERY);
    const [civilian] = spawn(sim, 1, { x: BAKERY.x + 4, y: BAKERY.y }, CIVILIST);
    spawn(sim, 1, { x: BAKERY.x + WALK_RANGE_NODES + 10, y: BAKERY.y }, BAKER);
    const posts = staffing(sim).flatMap((c) => (c.kind === 'assignWorker' ? [c] : []));
    expect(posts).toEqual([
      { kind: 'assignWorker', entity: civilian, building: bakery, jobPriority: [BAKER] },
    ]);
  });

  it('sends two builders to mend a damaged house', () => {
    const sim = townSim();
    const hq = place(sim, HQ_TYPE, HQ);
    const health = sim.world.mut(hq, Health);
    health.hitpoints = Math.trunc(health.max / 2);
    markShortPool(sim.world, sim, hq);
    spawn(sim, 4, { x: HQ.x + 6, y: HQ.y + 8 }, CIVILIST);
    const builders = staffing(sim).filter((c) => c.kind === 'setJob');
    expect(builders).toHaveLength(TOWN_REPAIR_BUILDERS);
  });

  it('holds every good of a standing store at the set count, down as well as up', () => {
    const sim = townSim();
    const hq = place(sim, HQ_TYPE, HQ);
    sim.world.mut(hq, Stockpile).amounts.set(FOOD_SIMPLE, 40);
    holdTownGoods(sim.world, ctxOf(sim), SEAT);
    expect([...sim.world.get(hq, Stockpile).amounts.values()].every((n) => n === AI_STOCK_REFILL_LEVEL)).toBe(
      true,
    );
  });
  it('fills a workshop’s inputs and takes its products down to half a slot', () => {
    const sim = townSim({}, [], bakingContent());
    const bakery = place(sim, BAKERY_TYPE, BAKERY);
    const stock = sim.world.mut(bakery, Stockpile).amounts;
    stock.set(WOOD, 0);
    stock.set(FOOD_SIMPLE, OUTPUT_SLOT);
    holdTownGoods(sim.world, ctxOf(sim), SEAT);
    const held = sim.world.get(bakery, Stockpile).amounts;
    expect([held.get(WOOD), held.get(FOOD_SIMPLE)]).toEqual([INPUT_SLOT, OUTPUT_SLOT / 2]);
  });
});

describe('ai program town - families', () => {
  function couple(sim: Simulation, at = HOME): { wife: Entity; home: Entity } {
    const home = place(sim, HOME_TYPE, at);
    const [wife] = spawn(sim, 1, { x: at.x + 6, y: at.y }, WOMAN_FIELDS);
    spawn(sim, 1, { x: at.x + 8, y: at.y }, CIVILIST);
    if (wife === undefined) throw new Error('setup: the spawn was refused');
    apply(sim, familyOrders(sim.world, ctxOf(sim), SEAT, undefined));
    sim.run(600); // the wedding walk
    if (!sim.world.has(wife, Marriage)) throw new Error('setup: the couple never married');
    apply(sim, [{ kind: 'assignHouse', entity: wife, house: home }]);
    return { wife, home };
  }

  it('marries a single woman and has a child at a home with food in the larder', () => {
    const sim = townSim();
    const { wife, home } = couple(sim);
    sim.world.mut(home, Stockpile).amounts.set(FOOD_SIMPLE, 3);
    const orders = familyOrders(sim.world, ctxOf(sim), SEAT, undefined);
    expect(orders).toEqual([{ kind: 'makeChild', entity: wife, child: 'male' }]);
  });

  it('orders a daughter while the women number under a third of the civilian men', () => {
    const sim = townSim();
    const { wife, home } = couple(sim);
    spawn(sim, 5, { x: HOME.x, y: HOME.y + 20 }, CIVILIST);
    sim.world.mut(home, Stockpile).amounts.set(FOOD_SIMPLE, 3);
    const orders = familyOrders(sim.world, ctxOf(sim), SEAT, undefined);
    expect(orders).toContainEqual({ kind: 'makeChild', entity: wife, child: 'female' });
  });

  it('orders one daughter a pass', () => {
    const sim = townSim();
    const first = couple(sim);
    const second = couple(sim, { x: HOME.x + 16, y: HOME.y });
    spawn(sim, 8, { x: HOME.x, y: HOME.y + 20 }, CIVILIST);
    for (const { home } of [first, second]) sim.world.mut(home, Stockpile).amounts.set(FOOD_SIMPLE, 3);
    const children = familyOrders(sim.world, ctxOf(sim), SEAT, undefined).filter(
      (c) => c.kind === 'makeChild',
    );
    expect(children).toEqual([{ kind: 'makeChild', entity: first.wife, child: 'female' }]);
  });

  it('has no child with an empty larder or at the unit limit', () => {
    const sim = townSim();
    const { home } = couple(sim);
    expect(familyOrders(sim.world, ctxOf(sim), SEAT, undefined)).toEqual([]);
    sim.world.mut(home, Stockpile).amounts.set(FOOD_SIMPLE, 3);
    const atLimit: MapAiSeat = {
      player: SEAT,
      allDisabled: false,
      computerDisabled: false,
      disabledComputerModules: [],
      conditions: [],
      tasks: [],
      unitLimit: 1,
    };
    expect(familyOrders(sim.world, ctxOf(sim), SEAT, atLimit)).toEqual([]);
  });
});

describe('ai program town - rebuilding', () => {
  it('raises a lost building again where it stood, beside others of its line', () => {
    const sim = townSim();
    const homes = [place(sim, HOME_TYPE, HOME), place(sim, HOME_TOP_TYPE, { x: HOME.x + 8, y: HOME.y })];
    spawn(sim, 1, { x: HOME.x, y: HOME.y + 8 }, CIVILIST);
    const houses = rebuildList(sim.world, ctxOf(sim), SEAT);
    const ctx = ctxOf(sim);
    expect(rebuildOrders(sim.world, ctx, terrainOf(sim), SEAT, houses, [])).toEqual([]);

    const lost = homes[1];
    if (lost === undefined) throw new Error('setup: the home was refused');
    sim.world.destroy(lost);
    const [site] = rebuildOrders(sim.world, ctxOf(sim), terrainOf(sim), SEAT, houses, []);
    if (site?.kind !== 'placeBuilding') throw new Error('nothing was raised again');
    expect(typedPlacement(sim.content, site)).toMatchObject({
      buildingType: HOME_TOP_TYPE,
      owner: SEAT,
      underConstruction: true,
    });
    expect(Math.abs(site.x - (HOME.x + 8)) + Math.abs(site.y - HOME.y)).toBeLessThanOrEqual(
      REBUILD_RADIUS_POINTS,
    );
  });

  /** A remembered home razed with the seat's people `crew` beside it, ready for a rebuild order. */
  function razedHome(sim: Simulation, crewJob = CIVILIST): ReturnType<typeof rebuildList> {
    const home = place(sim, HOME_TYPE, HOME);
    spawn(sim, 1, { x: HOME.x, y: HOME.y + 8 }, crewJob);
    const houses = rebuildList(sim.world, ctxOf(sim), SEAT);
    sim.world.destroy(home);
    return houses;
  }

  function rebuilds(sim: Simulation, houses: ReturnType<typeof rebuildList>): Command[] {
    const ctx = ctxOf(sim);
    const raiders = seatRaiders(sim.world, ctx, terrainOf(sim), SEAT);
    return rebuildOrders(sim.world, ctx, terrainOf(sim), SEAT, houses, raiders);
  }

  it('raises nothing while the seat has its unfinished sites already', () => {
    const sim = townSim();
    const houses = razedHome(sim);
    for (let i = 0; i < REBUILD_SITE_LIMIT; i++) {
      sim.enqueueSetup({
        kind: 'placeBuilding',
        ...placing(sim.content, HOME_TYPE, VIKING),
        x: HOME.x + 40 + 12 * i,
        y: HOME.y + 30,
        owner: SEAT,
        underConstruction: true,
      });
    }
    sim.step();
    expect(rebuilds(sim, houses)).toEqual([]);
  });

  it('raises nothing with an enemy fighter near the old spot', () => {
    const sim = townSim();
    const houses = razedHome(sim);
    spawn(sim, 1, { x: HOME.x + REBUILD_NEAR_POINTS / 2, y: HOME.y }, SPEARMAN, FOE);
    expect(rebuilds(sim, houses)).toEqual([]);
  });

  it('needs a civilian near the old spot, a soldier there building nothing', () => {
    const sim = townSim();
    expect(rebuilds(sim, razedHome(sim, SPEARMAN))).toEqual([]);
  });

  it('passes over a civilian aboard a vehicle, who stands nowhere', () => {
    const sim = townSim();
    const houses = razedHome(sim);
    const [aboard] = spawn(sim, 1, { x: HOME.x + 6, y: HOME.y + 8 }, CIVILIST);
    if (aboard === undefined) throw new Error('setup: the rider was refused');
    // Boarding takes the rider's position away; the fixture content has no vehicle to board.
    sim.world.remove(aboard, Position);
    expect(rebuilds(sim, houses).map((c) => typedPlacement(sim.content, c))).toMatchObject([
      { kind: 'placeBuilding', buildingType: HOME_TYPE },
    ]);
  });

  it('raises a lost house of a set every nation shares again in that set, as a seat nation may', () => {
    const base = aiContent();
    const sharedHomes = parseContentSet(
      withLooks({
        ...base,
        // The whole home chain, since an upgrade stays in its house's set.
        buildings: base.buildings.map((b) =>
          b.id.startsWith('home_level') ? { ...b, shared: true as const } : b,
        ),
      }),
    );
    const sim = townSim({}, [], sharedHomes);
    sim.enqueueSetup({ kind: 'setPlayerPlacementTribes', player: SEAT, tribes: [VIKING] });
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, HOME_TYPE, VIKING),
      x: HOME.x,
      y: HOME.y,
      owner: SEAT,
      force: true,
    });
    sim.step();
    const [home] = sim.world.query(Building);
    if (home === undefined) throw new Error('setup: the house was refused');
    expect(nationOf(sim.content, sim.world.get(home, Building))).toBeUndefined();
    spawn(sim, 1, { x: HOME.x, y: HOME.y + 8 }, CIVILIST);
    const houses = rebuildList(sim.world, ctxOf(sim), SEAT);
    sim.world.destroy(home);
    expect(rebuilds(sim, houses)).toMatchObject([
      { kind: 'placeBuilding', ...placing(sim.content, HOME_TYPE, VIKING), owner: SEAT },
    ]);
  });

  /** A wall and an open gate of the seat, remembered and then razed, with a civilian beside them. */
  function razedWalls(sim: Simulation): ReturnType<typeof wallList> {
    sim.enqueueSetup({ kind: 'setPlayerPlacementTribes', player: SEAT, tribes: [VIKING] });
    const gate = { x: HOME.x + 12, y: HOME.y };
    for (const command of [wallAt(WALL_ROW, HOME), wallAt(OPEN_GATE_ROW, gate)]) {
      sim.enqueueSetup({ ...command, underConstruction: false });
    }
    spawn(sim, 1, { x: HOME.x, y: HOME.y + 8 }, CIVILIST);
    const walls = wallList(sim.world, ctxOf(sim), terrainOf(sim), SEAT, { hx: HQ.x, hy: HQ.y });
    for (const e of [...sim.world.query(Palisade)]) sim.world.destroy(e);
    return walls;
  }

  function wallRebuilds(sim: Simulation, walls: ReturnType<typeof wallList>): PlayerCommand[] {
    const ctx = ctxOf(sim);
    const raiders = seatRaiders(sim.world, ctx, terrainOf(sim), SEAT);
    return wallRebuildOrders(sim.world, ctx, terrainOf(sim), SEAT, walls, raiders);
  }

  it('raises a lost wall and gate again where they stood, the gate shut', () => {
    const sim = townSim();
    const walls = razedWalls(sim);
    const orders = wallRebuilds(sim, walls);
    expect(orders).toEqual([
      { ...wallAt(WALL_ROW, HOME), underConstruction: true },
      { ...wallAt(SHUT_GATE_ROW, { x: HOME.x + 12, y: HOME.y }), underConstruction: true },
    ]);
    for (const command of orders) sim.enqueue(aiCommand(SEAT, command, 'map-ai'));
    sim.step();
    const raised = [...sim.world.query(Palisade)].map((e) => sim.world.get(e, Palisade).gfxIndex);
    expect(raised).toEqual([WALL_ROW, SHUT_GATE_ROW]);
    expect(wallRebuilds(sim, walls)).toEqual([]);
  });

  /** A segment with a gate whose post the map stood on the segment's node, both remembered. */
  function gateOverSegment(sim: Simulation): {
    walls: ReturnType<typeof wallList>;
    gateAt: { x: number; y: number };
  } {
    const gateAt = { x: HOME.x + 2, y: HOME.y };
    sim.enqueueSetup({ kind: 'setPlayerPlacementTribes', player: SEAT, tribes: [VIKING] });
    sim.enqueueSetup({ ...wallAt(WALL_ROW, HOME), underConstruction: false });
    sim.enqueueSetup({ ...wallAt(SHUT_GATE_ROW, gateAt), underConstruction: false, force: true });
    spawn(sim, 1, { x: HOME.x, y: HOME.y + 8 }, CIVILIST);
    return { walls: wallList(sim.world, ctxOf(sim), terrainOf(sim), SEAT, { hx: HQ.x, hy: HQ.y }), gateAt };
  }

  function destroyGate(sim: Simulation): void {
    const gate = [...sim.world.query(Palisade)].find((e) => sim.world.get(e, Palisade).gate !== null);
    if (gate === undefined) throw new Error('setup: the gate was refused');
    sim.world.destroy(gate);
  }

  it('raises a gate again across the segment the map stood its post on, never under a house built since', () => {
    const sim = townSim();
    const { walls, gateAt } = gateOverSegment(sim);
    destroyGate(sim);
    const orders = wallRebuilds(sim, walls);
    expect(orders).toEqual([
      {
        ...wallAt(SHUT_GATE_ROW, gateAt),
        underConstruction: true,
        waivedGround: [{ x: HOME.x, y: HOME.y, obstacle: 0, walls: 1 }],
      },
    ]);
    for (const command of orders) sim.enqueue(aiCommand(SEAT, command, 'map-ai'));
    sim.step();
    expect(wallRebuilds(sim, walls)).toEqual([]);

    destroyGate(sim);
    place(sim, HOME_TYPE, gateAt);
    expect(wallRebuilds(sim, walls)).toEqual([]);
  });

  it('keeps a gate out of a passage a wall took since, though the segment under its post is gone', () => {
    const sim = townSim();
    const { walls } = gateOverSegment(sim);
    for (const e of [...sim.world.query(Palisade)]) sim.world.destroy(e);
    sim.enqueueSetup({ ...wallAt(WALL_ROW, { x: HOME.x + 3, y: HOME.y }), underConstruction: false });
    sim.step();
    expect(wallRebuilds(sim, walls).map((c) => (c.kind === 'placePalisade' ? c.gfxIndex : null))).toEqual([
      WALL_ROW,
    ]);
  });

  it('drops a wall site whose ground a house took after the order', () => {
    const sim = townSim();
    const walls = razedWalls(sim);
    const orders = wallRebuilds(sim, walls);
    place(sim, HOME_TYPE, HOME);
    for (const command of orders) sim.enqueue(aiCommand(SEAT, command, 'map-ai'));
    sim.step();
    const raised = [...sim.world.query(Palisade)].map((e) => sim.world.get(e, Palisade).gfxIndex);
    expect(raised).toEqual([SHUT_GATE_ROW]);
  });

  it('raises no wall with an enemy fighter near it', () => {
    const sim = townSim();
    const walls = razedWalls(sim);
    spawn(sim, 1, { x: HOME.x + REBUILD_NEAR_POINTS / 2, y: HOME.y }, SPEARMAN, FOE);
    expect(wallRebuilds(sim, walls)).toEqual([]);
  });

  it('raises no wall none of the seat’s people stands near', () => {
    const sim = townSim();
    const walls = razedWalls(sim);
    for (const e of ownedSettlers(sim.world, SEAT)) sim.world.destroy(e);
    spawn(sim, 1, { x: HOME.x + REBUILD_NEAR_POINTS * 2, y: HOME.y }, CIVILIST);
    expect(wallRebuilds(sim, walls)).toEqual([]);
  });

  it('remembers the seat’s buildings on its first turn and staffs its town on the handler’s round', () => {
    const sim = townSim();
    place(sim, BAKERY_TYPE, BAKERY);
    const hq = place(sim, HQ_TYPE, HQ);
    spawn(sim, 2, { x: BAKERY.x + 6, y: BAKERY.y }, CIVILIST);
    sim.run(AI_HANDLER_ROUND_TICKS + 1);
    const carrier = mapAiEntity(sim.world, SEAT);
    if (carrier === null) throw new Error('the seat runs no program');
    expect(sim.world.get(carrier, MapAiState).houses.map((h) => placedType(sim.content, h))).toEqual([
      BAKERY_TYPE,
      HQ_TYPE,
    ]);
    expect(sim.world.get(hq, Stockpile).amounts.get(FOOD_SIMPLE)).toBe(AI_STOCK_REFILL_LEVEL);
    const posted = [...sim.world.query(Settler, JobAssignment)].filter(
      (e) => sim.world.get(e, Owner).player === SEAT,
    );
    expect(posted).toHaveLength(2);
    expect(sim.checkInvariants()).toEqual([]);
  });

  it('leaves the stores and posts to the strategic economy while it runs', () => {
    const sim = townSim({}, ['collectResources']);
    const hq = place(sim, HQ_TYPE, HQ);
    sim.run(AI_HANDLER_ROUND_TICKS + 1);
    expect(sim.world.get(hq, Stockpile).amounts.get(FOOD_SIMPLE) ?? 0).toBe(0);
  });
});
