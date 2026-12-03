export const CHEST_KINDS = ['wooden', 'magical'] as const;
export type ChestKind = (typeof CHEST_KINDS)[number];

/** Each kind's `landscapetypes.ini` slug (types 85 and 86 in the base data), the join from a chest to
 *  its landscape record on both the sim and the map side. */
export const CHEST_LANDSCAPE_SLUG: Readonly<Record<ChestKind, string>> = {
  wooden: 'chest_wooden',
  magical: 'chest_magical',
};

/**
 * A chest's contents types: the name a map document gives each (MAP-FORMAT.md "Terrain document") and
 * the original's number for it, which the world build hands the game. A row is added, never renamed,
 * renumbered or removed. Source basis: the original's chest behavior, whose numbers and reward kinds
 * the readable `chesttypes` string table corroborates, the two empty rows excepted, which it leaves
 * unnamed. `empty` and `nothing` hand out the same nothing and stay two rows so a converted map keeps
 * the original's number.
 */
export const CHEST_TYPES = {
  smallNourishingPotion: 1,
  largeNourishingPotion: 2,
  smallStaminaPotion: 3,
  largeStaminaPotion: 4,
  smallHealingPotion: 5,
  largeHealingPotion: 6,
  nourishingAmulet: 7,
  staminaAmulet: 8,
  strengthAmulet: 9,
  defenseAmulet: 10,
  precisionAmulet: 11,
  windAmulet: 12,
  empty: 13,
  food: 20,
  largeNourishingPotions: 21,
  largeStaminaPotions: 22,
  largeHealingPotions: 23,
  chainMail: 24,
  plateArmor: 25,
  shoes: 26,
  indulgence: 50,
  anyHousePaper: 51,
  towerPaper: 52,
  templePaper: 53,
  barracksPaper: 54,
  warehousePaper: 55,
  smallDwellingPaper: 56,
  largeDwellingPaper: 57,
  wellPaper: 60,
  farmPaper: 61,
  millPaper: 62,
  bakeryPaper: 63,
  headquartersPaper: 64,
  schoolPaper: 65,
  smithyPaperAndSmith: 70,
  alchemistHut1PaperAndDruid: 71,
  coinMintPaperAndCoinMaker: 72,
  alchemistHut2PaperAndDruid: 73,
  armoryPaperAndArmorer: 74,
  wolves: 90,
  catapult: 91,
  civilians: 92,
  women: 93,
  swordsmen: 94,
  archers: 95,
  lions: 96,
  nothing: 100,
} as const satisfies Readonly<Record<string, number>>;
export type ChestTypeName = keyof typeof CHEST_TYPES;

/** Every chest type's name, in the order of its number. */
export const CHEST_TYPE_NAMES = Object.keys(CHEST_TYPES) as readonly ChestTypeName[];

const NAME_OF_CHEST_TYPE: ReadonlyMap<number, ChestTypeName> = new Map(
  CHEST_TYPE_NAMES.map((name) => [CHEST_TYPES[name], name]),
);

/** The name of chest type number `code`; undefined for a number no row has. */
export function nameOfChestType(code: number): ChestTypeName | undefined {
  return NAME_OF_CHEST_TYPE.get(code);
}
