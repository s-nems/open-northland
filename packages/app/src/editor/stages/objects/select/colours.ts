import type { ObjectCategory } from '@open-northland/editor/objects';

/** The colour of a selected thing's ring or dot and of its category's chip, so a selection of many
 *  kinds reads apart on the map: close categories share one. Editor design values, picked to stand out
 *  on grass, sand, rock and water alike. */
const BUILDING = 0xf3c55a;
const UNIT = 0x6fd3ff;
const ANIMAL = 0xff9a3c;
const PLANT = 0x9be86f;
const STONE = 0xb79cff;
const WALL = 0xff6a6a;
const OTHER = 0xff86d4;

export const CATEGORY_COLOUR: Readonly<Record<ObjectCategory, number>> = {
  buildings: BUILDING,
  people: UNIT,
  vehicles: UNIT,
  signposts: UNIT,
  animals: ANIMAL,
  fish: ANIMAL,
  plants: PLANT,
  rocks: STONE,
  deposits: STONE,
  walls: WALL,
  effects: OTHER,
  goods: OTHER,
  chests: OTHER,
  decor: OTHER,
  other: OTHER,
};

/** `colour` as a CSS hex colour. */
export const cssColour = (colour: number): string => `#${colour.toString(16).padStart(6, '0')}`;
