import { grassTerrain } from '@open-northland/content/catalog/buildings';
import { VEHICLE_CATAPULT, VEHICLE_HANDCART } from '@open-northland/content/catalog/ids/index';
import { JOB_BUILDER, JOB_CIVILIST } from '@open-northland/content/catalog/jobs';
import type { Entity, Simulation } from '@open-northland/sim';
import { components, fx, systems } from '@open-northland/sim';
import {
  ARMED,
  CIVILIAN,
  type SandboxPerson,
  spawnFieldsOf,
  spawnSettlerDirect,
  spawnVehicleDirect,
} from '@open-northland/world/game/sandbox/index';
import { goodBySlug } from '../sandbox-queries.js';
import type { SceneDefinition } from '../types.js';

const MAP_W = 30;
const MAP_H = 24;
const ARMY_MAP_W = 36;
const ARMY_MAP_H = 34;
const INITIAL_ZOOM = 0.9;
const ARMY_ZOOM = 0.7;
const RUN_TICKS = 200;

/** One rank: who its men are, how many, and its block: the first cell column, the columns abreast (two unless
 *  set), the first cell row (`FIRST_ROW` unless set); files stand a row apart. */
interface Rank {
  readonly who: SandboxPerson;
  readonly count: number;
  readonly x: number;
  readonly width?: number;
  readonly y?: number;
  readonly armor?: string;
  /** Every n-th of the rank carries this bag, starting with the first. */
  readonly bag?: { readonly every: number; readonly goods: readonly string[] };
  /** Every n-th of the rank stands wounded, at `pct` of its pool. */
  readonly wounded?: { readonly every: number; readonly pct: number };
  /** Every n-th of the rank stands at these shares of its energy and stamina, over 100 with a reserve from
   *  a meal and a sleep at home. */
  readonly needs?: { readonly every: number; readonly energyPct: number; readonly staminaPct: number };
}

const FIRST_ROW = 6;
const ABREAST = 2;
const FILE_STEP = 2;
const RANKS: readonly Rank[] = [
  {
    who: ARMED.shortBow,
    count: 12,
    x: 9,
    armor: 'armor_leather',
    bag: { every: 2, goods: ['potion_heal_big', 'potion_food_small'] },
    wounded: { every: 4, pct: 40 },
  },
  {
    who: ARMED.shortSword,
    count: 8,
    x: 11,
    armor: 'armor_chain',
    bag: { every: 3, goods: ['potion_heal_small'] },
    needs: { every: 3, energyPct: 75, staminaPct: 40 },
  },
  { who: ARMED.ironSpear, count: 6, x: 13, wounded: { every: 3, pct: 18 } },
  { who: JOB_BUILDER, count: 4, x: 16 },
  { who: CIVILIAN.woman, count: 3, x: 18 },
  { who: JOB_CIVILIST, count: 2, x: 20 },
];
const CATAPULTS = [
  { x: 6, y: 8 },
  { x: 6, y: 13 },
] as const;
const HANDCART = { x: 22, y: 9 } as const;

/** A big army, past the roster's compact threshold: three blocks of forty. */
const ARMY_BLOCK = 40;
const ARMY_ABREAST = 8;
const ARMY: readonly Rank[] = [
  {
    who: ARMED.shortBow,
    count: ARMY_BLOCK,
    x: 3,
    width: ARMY_ABREAST,
    y: 4,
    armor: 'armor_leather',
    bag: { every: 2, goods: ['potion_heal_big'] },
    wounded: { every: 5, pct: 40 },
    needs: { every: 4, energyPct: 130, staminaPct: 150 },
  },
  {
    who: ARMED.shortSword,
    count: ARMY_BLOCK,
    x: 14,
    width: ARMY_ABREAST,
    y: 4,
    armor: 'armor_chain',
    bag: { every: 3, goods: ['mead'] },
    wounded: { every: 7, pct: 18 },
    needs: { every: 3, energyPct: 75, staminaPct: 40 },
  },
  {
    who: ARMED.ironSpear,
    count: ARMY_BLOCK,
    x: 25,
    width: ARMY_ABREAST,
    y: 4,
    needs: { every: 2, energyPct: 45, staminaPct: 65 },
  },
];
const PERCENT = 100;

const { Equipment, Health } = components;

function outfit(sim: Simulation, e: Entity, rank: Rank, index: number): void {
  // A woman wears nothing; a builder spawned outside the command path has no inventory until given one.
  if (rank.who === CIVILIAN.woman) return;
  if (!sim.world.has(e, Equipment)) {
    sim.world.add(e, Equipment, {
      boots: null,
      tool: null,
      weapon: null,
      armor: null,
      misc: Array.from({ length: components.MISC_EQUIP_SLOTS }, () => null),
    });
  }
  const equipment = sim.world.mut(e, Equipment);
  const slot = (slug: string) => ({ goodType: goodBySlug(sim, slug), degreeOfUse: fx.fromInt(0) });
  const weapon = spawnFieldsOf(sim.content, rank.who).equipment?.weapon;
  if (weapon != null) equipment.weapon = { goodType: weapon.goodType, degreeOfUse: fx.fromInt(0) };
  if (rank.armor !== undefined) equipment.armor = slot(rank.armor);
  if (rank.who === JOB_BUILDER) equipment.tool = slot('tool_iron');
  if (rank.bag !== undefined && index % rank.bag.every === 0) {
    equipment.misc = [...rank.bag.goods.map(slot), ...equipment.misc.slice(rank.bag.goods.length)];
  }
}

function wound(sim: Simulation, e: Entity, rank: Rank, index: number): void {
  if (rank.wounded === undefined || index % rank.wounded.every !== 0) return;
  const health = sim.world.mut(e, Health);
  health.hitpoints = Math.max(1, Math.round((health.max * rank.wounded.pct) / PERCENT));
}

function setNeeds(sim: Simulation, e: Entity, rank: Rank, index: number): void {
  if (rank.needs === undefined || index % rank.needs.every !== 0) return;
  const bars = systems.mutNeeds(sim.world, e, sim.tick);
  bars.hunger = fx.div(fx.fromInt(PERCENT - rank.needs.energyPct), fx.fromInt(PERCENT));
  bars.fatigue = fx.div(fx.fromInt(PERCENT - rank.needs.staminaPct), fx.fromInt(PERCENT));
}

function spawnRanks(sim: Simulation, ranks: readonly Rank[]): void {
  for (const rank of ranks) {
    const width = rank.width ?? ABREAST;
    for (let index = 0; index < rank.count; index++) {
      const e = spawnSettlerDirect(
        sim,
        rank.who,
        rank.x + (index % width),
        (rank.y ?? FIRST_ROW) + Math.floor(index / width) * FILE_STEP,
      );
      outfit(sim, e, rank, index);
      wound(sim, e, rank, index);
      setNeeds(sim, e, rank, index);
    }
  }
}

function build(sim: Simulation): void {
  spawnRanks(sim, RANKS);
  for (const at of CATAPULTS) spawnVehicleDirect(sim, VEHICLE_CATAPULT, at.x, at.y);
  spawnVehicleDirect(sim, VEHICLE_HANDCART, HANDCART.x, HANDCART.y);
}

const SETTLERS = RANKS.reduce((sum, rank) => sum + rank.count, 0);
const ARMY_SETTLERS = ARMY.reduce((sum, rank) => sum + rank.count, 0);

export const groupPanelScene: SceneDefinition = {
  id: 'group-panel',
  seed: 23,
  terrain: grassTerrain(MAP_W, MAP_H),
  needs: true,
  initialZoom: INITIAL_ZOOM,
  build,
  runTicks: RUN_TICKS,
  checks: [
    {
      label: 'the whole company stands: every settler and vehicle a marquee can take',
      predicate: (sim) =>
        [...sim.world.query(components.Settler)].length === SETTLERS &&
        [...sim.world.query(components.Vehicle)].length === CATAPULTS.length + 1,
    },
    {
      label: 'the wounded still stand wounded, so the group panel has someone to count',
      predicate: (sim) =>
        [...sim.world.query(Health, components.Settler)].some((e) => {
          const health = sim.world.get(e, Health);
          return health.hitpoints < health.max;
        }),
    },
  ],
};

export const groupPanelArmyScene: SceneDefinition = {
  id: 'group-panel-army',
  seed: 23,
  terrain: grassTerrain(ARMY_MAP_W, ARMY_MAP_H),
  needs: true,
  initialZoom: ARMY_ZOOM,
  build: (sim) => spawnRanks(sim, ARMY),
  runTicks: RUN_TICKS,
  checks: [
    {
      label: 'the whole army stands, more than the roster shows at full size',
      predicate: (sim) => [...sim.world.query(components.Settler)].length === ARMY_SETTLERS,
    },
  ],
};

/** UI acceptance arrangement, not a reconstruction of an original map. */
export const groupSelectionScene: SceneDefinition = {
  id: 'group-selection',
  seed: 23,
  terrain: grassTerrain(MAP_W, MAP_H),
  needs: false,
  initialZoom: INITIAL_ZOOM,
  build(sim): void {
    spawnRanks(sim, [
      { who: ARMED.shortBow, count: 4, x: 9, armor: 'armor_leather', bag: { every: 2, goods: ['mead'] } },
      { who: ARMED.longBow, count: 4, x: 12 },
      { who: ARMED.shortSword, count: 4, x: 15, armor: 'armor_chain' },
      { who: ARMED.longSword, count: 2, x: 18, bag: { every: 1, goods: ['mead'] } },
      { who: ARMED.ironSpear, count: 4, x: 9, y: 14 },
      { who: JOB_CIVILIST, count: 2, x: 12, y: 14 },
    ]);
    for (const at of CATAPULTS) spawnVehicleDirect(sim, VEHICLE_CATAPULT, at.x, at.y);
    spawnVehicleDirect(sim, VEHICLE_HANDCART, HANDCART.x, HANDCART.y);
  },
  runTicks: 20,
  checks: [
    {
      label: 'the mead stays equipped until a drink is ordered',
      predicate: (sim) => {
        const mead = goodBySlug(sim, 'mead');
        return (
          [...sim.world.query(Equipment)].filter((e) =>
            sim.world.get(e, Equipment).misc.some((slot) => slot?.goodType === mead),
          ).length === 4
        );
      },
    },
  ],
};
