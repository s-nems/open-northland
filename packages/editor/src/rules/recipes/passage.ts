import type { LogicSound, SubMapId } from '@open-northland/data';
import type { ActionLine } from '@open-northland/map-format';
import type { MapContent } from '../../model/index.js';
import { NO_OUTCOME, oneRule } from './outcome.js';
import { type Trigger, triggerLines } from './trigger.js';
import { type PageChoice, type PlaceChoice, type RecipeEdit, writeRecipe } from './writer.js';

/** Editor design value: the most objects a passage removes one by one, each a point and a line of its
 *  own; a wider passage takes an area. */
export const MAX_PASSAGE_OBJECTS = 20;

/** A replacement takes the graphic's first size, as 706 of the corpus's 737 replacements do, and is
 *  laid also where something stands, as nearly all of them are. */
const REPLACEMENT_SIZE = 1;
const REPLACEMENT_FORCED = true;

/** What a passage changes: the objects at points, each where an object stands, each removed or put in
 *  place of by object `replacement` (a closed door by an open one); or every object of an area. */
export type PassageObjects =
  | {
      readonly kind: 'points';
      readonly points: readonly PlaceChoice<'point'>[];
      /** The `[GfxLandscape]` name put in place of each object; null to remove them. */
      readonly replacement: string | null;
    }
  | { readonly kind: 'area'; readonly area: PlaceChoice<'area'> };

/** What „Otwórz przejście” asks. */
interface OpenPath {
  readonly objects: PassageObjects;
  readonly trigger: Trigger;
  /** A sound played at a point once the way is open; null for none. */
  readonly sound: { readonly sound: LogicSound; readonly point: PlaceChoice<'point'> } | null;
  /** The page shown after; null for none. */
  readonly page: PageChoice | null;
}

/** The names the recipe writes in the author's language: its folder's, its rule's and a new page's. */
interface PassageNames {
  readonly folder: string;
  readonly rule: string;
  readonly page: string;
}

/**
 * „Otwórz przejście”: one rule, on at start, that removes the objects or puts the replacement in their
 * place once the trigger holds, the corpus's pairing of an area reached with `removeObject` and
 * `placeObject`, then plays the sound and shows the page.
 */
export function openPath(
  map: MapContent,
  subMap: SubMapId | null,
  values: OpenPath,
  names: PassageNames,
): RecipeEdit {
  const { objects } = values;
  if (
    objects.kind === 'points' &&
    (objects.points.length === 0 || objects.points.length > MAX_PASSAGE_OBJECTS)
  )
    throw new RangeError(`rules: a passage removes 1 to ${MAX_PASSAGE_OBJECTS} objects one by one`);
  return writeRecipe(map, subMap, names.folder, (writer) => {
    const conditions = triggerLines(writer, values.trigger);
    const removed: ActionLine[] = [];
    if (objects.kind === 'area') {
      const area = writer.place(objects.area);
      if (area !== null) removed.push({ kind: 'removeObjectsInArea', area, objects: 'all' });
    } else {
      const { replacement } = objects;
      for (const each of objects.points) {
        const point = writer.place(each);
        if (point === null) continue;
        removed.push({ kind: 'removeObject', point });
        if (replacement !== null)
          removed.push({
            kind: 'placeObject',
            point,
            object: replacement,
            size: REPLACEMENT_SIZE,
            force: REPLACEMENT_FORCED,
          });
      }
    }
    const { sound } = values;
    const heard = sound === null ? undefined : writer.place(sound.point);
    const played: ActionLine[] =
      sound === null || heard === undefined || heard === null
        ? []
        : [{ kind: 'playSound', sound: sound.sound, point: heard }];
    const actions = heard === null ? null : [...removed, ...played];
    return oneRule(writer, names, conditions, actions, { ...NO_OUTCOME, page: values.page });
  });
}
