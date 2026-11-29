import { ANIMAL_FLAG } from '@open-northland/data';
import type { SubMapId } from '@open-northland/data/map-format';
import type { MapContent } from '../../model/index.js';
import { type PlaceChoice, type RecipeEdit, writeRecipe } from './writer.js';

/** Editor design value: the hexes round the lair it counts its animals in, to start with and at least.
 *  The animals roam from where they appear, so a smaller area loses sight of them and the lair overfills. */
export const LAIR_RANGE = 25;
/** A lair's animal keeps the territory it appears in, never breeds and stays close to its place, so the
 *  lair alone decides how many there are. */
const LAIR_TRAITS = ANIMAL_FLAG.FIXED_WORK_CENTER | ANIMAL_FLAG.NEVER_BREEDS | ANIMAL_FLAG.NARROW_STAY_RANGE;
/** A lair's animal comes grown. */
const GROWN = 'adult_animal';

/** What „Legowisko zwierząt” asks. */
export interface AnimalLair {
  /** Where the animals appear. */
  readonly point: PlaceChoice<'point'>;
  /** The wild species. */
  readonly species: string;
  /** Seconds of play between two animals. */
  readonly seconds: number;
  /** How many of the species the area holds at most. */
  readonly most: number;
  /** The hexes round the point the lair counts its animals in. */
  readonly range: number;
}

/** The names the recipe writes in the author's language: its folder's, its two rules' and the area's. */
export interface LairNames {
  readonly folder: string;
  readonly full: string;
  readonly spawn: string;
  readonly area: string;
}

/**
 * „Legowisko zwierząt”: rule `full`, never switched on, holds while none of its conditions does, that is
 * while fewer than `most` wild animals of the species live in the area round the point; rule `spawn`, on
 * and repeating, asks it and waits its time, the pause written last, then a grown wild animal appears at
 * the point. A pause cannot stand in `full` itself: under „żaden z warunków” a time not yet gone counts
 * as a condition that does not hold, so the rule would hold at every check.
 */
export function animalLair(
  map: MapContent,
  subMap: SubMapId | null,
  values: AnimalLair,
  names: LairNames,
): RecipeEdit {
  return writeRecipe(map, subMap, names.folder, (writer) => {
    const point = writer.place(values.point);
    const at = writer.script().places.find((place) => place.id === point);
    const area =
      at === undefined
        ? null
        : writer.place({
            place: { kind: 'area', hx: at.hx, hy: at.hy, range: values.range },
            label: names.area,
          });
    const [full, spawn] = writer.ruleIds(2) ?? [];
    if (point === null || area === null || full === undefined || spawn === undefined) return [];
    const { species: tribe } = values;
    return [
      {
        id: full,
        label: names.full,
        active: false,
        require: 'none',
        conditions: [{ op: 'NumberOfAnimalsInArea', player: 'wild', tribe, amount: values.most, area }],
        actions: [],
      },
      {
        id: spawn,
        label: names.spawn,
        active: true,
        repeat: true,
        conditions: [
          { op: 'CheckMission', rule: full },
          { op: 'TimeGone', seconds: values.seconds },
        ],
        actions: [
          {
            op: 'SetAnimal',
            player: 'wild',
            tribe,
            job: GROWN,
            point,
            animals: 'untagged',
            behaviour: LAIR_TRAITS,
          },
        ],
      },
    ];
  });
}
