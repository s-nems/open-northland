import {
  CHEST_TYPE_NAMES,
  CHEST_TYPES,
  type ChestKind,
  type ChestTypeName,
  CIVILIAN_PROFESSION,
  type ContentSet,
  PROFESSION_JOBS,
  SOLDIER_PROFESSION,
} from '@open-northland/data';
import type { Paper, PaperKind } from '../../components/index.js';
import { contentIndex } from '../../core/content-index.js';
import type { HexDirection } from '../../nav/halfcell.js';

/**
 * What a chest type hands out when opened. `count` for goods is per chest kind, a magical chest holding
 * more of the same; `spillFrom` is the chest's neighbour the heap starts on. Content is named by catalog slug, resolved against the running content set so the
 * sandbox catalog and real content both work; a slug the content lacks hands out nothing.
 */
export type ChestReward =
  | {
      readonly kind: 'goods';
      readonly good: string;
      readonly count: Readonly<Record<ChestKind, number>>;
      readonly spillFrom: HexDirection;
    }
  | { readonly kind: 'paper'; readonly paper: PaperKind; readonly house?: string }
  /** A stocked-house paper, its worker, and the production permanently enabled with it. */
  | {
      readonly kind: 'workshop';
      readonly house: string;
      readonly worker: string;
      readonly goods: readonly string[];
    }
  /** People of a trade, a soldier's with the weapon good he holds, women with their sex. */
  | {
      readonly kind: 'settlers';
      readonly job: string;
      readonly weapon?: string;
      readonly female?: true;
      readonly count: number;
    }
  | { readonly kind: 'animals'; readonly tribe: string; readonly count: number }
  /** A vehicle of the named type, spawned at the chest for the opener. */
  | { readonly kind: 'vehicle'; readonly vehicle: string }
  /** Nothing of its own: the map's rule answers the opening. */
  | { readonly kind: 'nothing' };

const SINGLE = { wooden: 1, magical: 3 } as const;
const POTIONS = { wooden: 12, magical: 18 } as const;
const WEAR = { wooden: 6, magical: 9 } as const;
const SPAWNED_SETTLERS = 3;
const EMPTY: ChestReward = { kind: 'nothing' };

// Original behavior: single items start their heap south-east of the chest, bulk rows south-west.
function goods(good: string, count: Readonly<Record<ChestKind, number>>): ChestReward {
  return { kind: 'goods', good, count, spillFrom: 'southEast' };
}
function bulk(good: string, count: Readonly<Record<ChestKind, number>>): ChestReward {
  return { kind: 'goods', good, count, spillFrom: 'southWest' };
}
function house(house: string): ChestReward {
  return { kind: 'paper', paper: 'placeHouse', house };
}
function workshop(house: string, worker: string, goods: readonly string[]): ChestReward {
  return { kind: 'workshop', house, worker, goods };
}
function settlers(job: string): ChestReward {
  return { kind: 'settlers', job, count: SPAWNED_SETTLERS };
}
/** The civilian's trade, which a woman holds too. */
const CIVILIAN_JOB = PROFESSION_JOBS[CIVILIAN_PROFESSION] ?? '';
function women(): ChestReward {
  return { kind: 'settlers', job: CIVILIAN_JOB, female: true, count: SPAWNED_SETTLERS };
}
/** The soldier's trade. */
const SOLDIER_JOB = PROFESSION_JOBS[SOLDIER_PROFESSION] ?? '';
function soldiers(weapon: string): ChestReward {
  return { kind: 'settlers', job: SOLDIER_JOB, weapon, count: SPAWNED_SETTLERS };
}

/**
 * What each chest type hands out, by its `CHEST_TYPES` name. Source basis: the original's chest
 * behavior, whose reward kinds the readable `chesttypes` string table corroborates; the counts are the
 * original's and unconfirmed by observation. Ids are written as their catalog slugs.
 */
const REWARDS = {
  smallNourishingPotion: goods('potion_food_small', SINGLE),
  largeNourishingPotion: goods('potion_food_big', SINGLE),
  smallStaminaPotion: goods('potion_stamina_small', SINGLE),
  largeStaminaPotion: goods('potion_stamina_big', SINGLE),
  smallHealingPotion: goods('potion_heal_small', SINGLE),
  largeHealingPotion: goods('potion_heal_big', SINGLE),
  nourishingAmulet: goods('amulet_food', SINGLE),
  staminaAmulet: goods('amulet_stamina', SINGLE),
  strengthAmulet: goods('amulet_strength', SINGLE),
  defenseAmulet: goods('amulet_defense', SINGLE),
  precisionAmulet: goods('amulet_crithit', SINGLE),
  windAmulet: goods('amulet_speed', SINGLE),
  // Original behavior: the open-chest dispatch hands out nothing for either empty type; maps author both
  // on chests their rules pay for.
  empty: EMPTY,
  food: bulk('food_simple', { wooden: 30, magical: 48 }),
  largeNourishingPotions: bulk('potion_food_big', POTIONS),
  largeStaminaPotions: bulk('potion_stamina_big', POTIONS),
  largeHealingPotions: bulk('potion_heal_big', POTIONS),
  chainMail: bulk('armor_chain', WEAR),
  plateArmor: bulk('armor_plate', WEAR),
  shoes: bulk('shoes', WEAR),
  // The `chesttypes` string table names this row an indulgence; the original hands out a place-any paper.
  indulgence: { kind: 'paper', paper: 'placeAny' },
  anyHousePaper: { kind: 'paper', paper: 'placeAny' },
  towerPaper: house('tower_01'),
  templePaper: house('work_temple'),
  barracksPaper: house('barracks'),
  warehousePaper: house('stock_02'),
  smallDwellingPaper: house('home_level_01'),
  largeDwellingPaper: house('home_level_04'),
  wellPaper: house('work_well_00'),
  farmPaper: house('work_farm_00'),
  millPaper: house('work_mill_00'),
  bakeryPaper: house('work_bakery_00'),
  headquartersPaper: house('headquarters'),
  schoolPaper: house('school'),
  smithyPaperAndSmith: workshop('work_smithy_01', 'smith', ['sword_long']),
  alchemistHut1PaperAndDruid: workshop('work_druid_00', 'druid', ['holy_oil']),
  coinMintPaperAndCoinMaker: workshop('work_coin_mint', 'coin_maker', ['coin']),
  alchemistHut2PaperAndDruid: workshop('work_druid_01', 'druid', [
    'holy_oil',
    'potion_food_small',
    'potion_stamina_small',
    'potion_heal_small',
  ]),
  armoryPaperAndArmorer: workshop('work_armory_00', 'armorer', ['bow_short']),
  wolves: { kind: 'animals', tribe: 'wolves', count: 5 },
  catapult: { kind: 'vehicle', vehicle: 'catapult' },
  civilians: settlers(CIVILIAN_JOB),
  women: women(),
  swordsmen: soldiers('sword_long'),
  archers: soldiers('bow_long'),
  lions: { kind: 'animals', tribe: 'lions', count: 3 },
  nothing: EMPTY,
} satisfies Readonly<Record<ChestTypeName, ChestReward>>;

/** The chest-type table, keyed by the number a chest's contents type lowers to. */
export const CHEST_CONTENTS: ReadonlyMap<number, ChestReward> = new Map(
  CHEST_TYPE_NAMES.map((name): [number, ChestReward] => [CHEST_TYPES[name], REWARDS[name]]),
);

/** A chest reward with its slugs resolved to the running content's type ids. */
export type ResolvedChestReward =
  | {
      readonly kind: 'goods';
      readonly goodType: number;
      readonly amount: number;
      readonly spillFrom: HexDirection;
    }
  | { readonly kind: 'paper'; readonly paper: Paper }
  | {
      readonly kind: 'workshop';
      readonly paper: Paper;
      readonly jobType: number;
      readonly goodTypes: readonly number[];
    }
  | {
      readonly kind: 'settlers';
      readonly jobType: number;
      readonly weaponGood?: number;
      readonly female?: true;
      readonly count: number;
    }
  | { readonly kind: 'animals'; readonly tribe: number; readonly count: number }
  | { readonly kind: 'vehicle'; readonly vehicleType: number }
  | { readonly kind: 'nothing' };

const NOTHING: ResolvedChestReward = { kind: 'nothing' };

/** The reward chest type `contents` in a `kind` chest hands out on this content, or `nothing`. */
export function resolveChestReward(
  content: ContentSet,
  kind: ChestKind,
  contents: number,
): ResolvedChestReward {
  const reward = CHEST_CONTENTS.get(contents);
  if (reward === undefined) return NOTHING;
  const index = contentIndex(content);
  switch (reward.kind) {
    case 'goods': {
      const goodType = index.goodTypeBySlug.get(reward.good);
      return goodType === undefined
        ? NOTHING
        : { kind: 'goods', goodType, amount: reward.count[kind], spillFrom: reward.spillFrom };
    }
    case 'paper': {
      if (reward.house === undefined) return { kind: 'paper', paper: { kind: reward.paper, param: 0 } };
      const param = index.buildingTypeBySlug.get(reward.house);
      return param === undefined ? NOTHING : { kind: 'paper', paper: { kind: reward.paper, param } };
    }
    case 'workshop': {
      const param = index.buildingTypeBySlug.get(reward.house);
      const jobType = index.jobTypeBySlug.get(reward.worker);
      const goodTypes: number[] = [];
      for (const id of reward.goods) {
        const goodType = index.goodTypeBySlug.get(id);
        if (goodType === undefined) return NOTHING;
        goodTypes.push(goodType);
      }
      if (param === undefined || jobType === undefined) return NOTHING;
      return {
        kind: 'workshop',
        paper: { kind: 'placeStockedHouse', param },
        jobType,
        goodTypes,
      };
    }
    case 'settlers': {
      const jobType = index.jobTypeBySlug.get(reward.job);
      if (jobType === undefined) return NOTHING;
      if (reward.female === true) return { kind: 'settlers', jobType, female: true, count: reward.count };
      if (reward.weapon === undefined) return { kind: 'settlers', jobType, count: reward.count };
      const weaponGood = index.goodTypeBySlug.get(reward.weapon);
      return weaponGood === undefined
        ? NOTHING
        : { kind: 'settlers', jobType, weaponGood, count: reward.count };
    }
    case 'animals': {
      const tribe = index.tribeTypeBySlug.get(reward.tribe);
      if (tribe === undefined || !index.animalsByTribe.has(tribe)) return NOTHING;
      return { kind: 'animals', tribe, count: reward.count };
    }
    case 'vehicle': {
      const vehicleType = index.vehicleTypeBySlug.get(reward.vehicle);
      return vehicleType === undefined ? NOTHING : { kind: 'vehicle', vehicleType };
    }
    case 'nothing':
      return NOTHING;
  }
}
