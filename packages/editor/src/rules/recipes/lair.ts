import type { AnimalAge, SubMapId } from '@open-northland/data';
import type { AnimalTrait } from '@open-northland/map-format';
import type { MapContent } from '../../model/index.js';
import { type PlaceChoice, type RecipeEdit, writeRecipe } from './writer.js';

/** Editor design value: the hexes round the lair it counts its animals in, to start with and at least.
 *  The animals roam from where they appear, so a smaller area loses sight of them and the lair overfills. */
export const LAIR_RANGE = 25;
/** A lair's animal keeps the territory it appears in, never breeds and stays close to its place, so the
 *  lair alone decides how many there are. */
const LAIR_TRAITS: readonly AnimalTrait[] = ['fixedPlace', 'neverBreeds', 'staysClose'];
/** A lair's animal comes grown. */
const GROWN: AnimalAge = 'adult';

/** What „Legowisko zwierząt” asks. */
interface AnimalLair {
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
interface LairNames {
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
    const at = writer.script().places.find((place) => place.id === point && place.kind === 'point');
    const area =
      at?.kind !== 'point'
        ? null
        : writer.place({
            place: { kind: 'area', hx: at.hx, hy: at.hy, range: values.range },
            label: names.area,
          });
    const [full, spawn] = writer.ruleIds(2) ?? [];
    if (point === null || area === null || full === undefined || spawn === undefined) return [];
    const { species } = values;
    return [
      {
        id: full,
        label: names.full,
        active: false,
        require: 'none',
        conditions: [{ kind: 'animalCountInArea', seat: 'wild', species, count: values.most, area }],
        actions: [],
      },
      {
        id: spawn,
        label: names.spawn,
        active: true,
        repeat: true,
        conditions: [
          { kind: 'ruleHolds', rule: full },
          { kind: 'timePassed', seconds: values.seconds },
        ],
        actions: [
          {
            kind: 'spawnAnimal',
            seat: 'wild',
            species,
            age: GROWN,
            point,
            into: 'none',
            behavior: [...LAIR_TRAITS],
          },
        ],
      },
    ];
  });
}
