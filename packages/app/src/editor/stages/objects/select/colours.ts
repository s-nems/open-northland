import type { ObjectSection } from '@open-northland/editor/objects';

/** The colour of a selected thing's ring or dot and of its section's chip, so a selection of many
 *  kinds reads apart on the map: close sections share one. Editor design values, picked to stand out
 *  on grass, sand, rock and water alike. */
const BUILDING = 0xf3c55a;
const UNIT = 0x6fd3ff;
const ANIMAL = 0xff9a3c;
const PLANT = 0x9be86f;
const STONE = 0xb79cff;
const WALL = 0xff6a6a;
const OTHER = 0xff86d4;

export const SECTION_COLOUR: Readonly<Record<ObjectSection, number>> = {
  plants: PLANT,
  rocks: STONE,
  deposits: STONE,
  animals: ANIMAL,
  fish: ANIMAL,
  goods: OTHER,
  chests: OTHER,
  houses: OTHER,
  ruins: OTHER,
  wrecks: OTHER,
  figures: OTHER,
  dungeons: OTHER,
  bridges: OTHER,
  effects: OTHER,
  ornaments: OTHER,
  christmasFigures: OTHER,
  christmasOrnaments: OTHER,
  buildings: BUILDING,
  people: UNIT,
  monsters: UNIT,
  vehicles: UNIT,
  walls: WALL,
  signposts: UNIT,
  markers: OTHER,
  gathered: OTHER,
};

/** `colour` as a CSS hex colour. */
export const cssColour = (colour: number): string => `#${colour.toString(16).padStart(6, '0')}`;
