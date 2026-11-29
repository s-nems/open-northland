import type { ResultLine, SubMapId } from '@open-northland/data/map-format';
import type { MapContent } from '../../model/index.js';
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
export interface OpenPath {
  readonly objects: PassageObjects;
  readonly trigger: Trigger;
  /** A sound played at a point once the way is open; null for none. */
  readonly sound: { readonly sound: number; readonly point: PlaceChoice<'point'> } | null;
  /** The page shown after; null for none. */
  readonly page: PageChoice | null;
}

/** The names the recipe writes in the author's language: its folder's, its rule's and a new page's. */
export interface PassageNames {
  readonly folder: string;
  readonly rule: string;
  readonly page: string;
}

/**
 * „Otwórz przejście”: one rule, on at start, that removes the objects or puts the replacement in their
 * place once the trigger holds, the corpus's pairing of an area reached with `RemoveLandscape` and
 * `SetLandscape`, then plays the sound and shows the page.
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
    const removed: ResultLine[] = [];
    if (objects.kind === 'area') {
      const area = writer.place(objects.area);
      if (area !== null) removed.push({ op: 'RemoveLandscapesInArea', area });
    } else {
      const { replacement } = objects;
      for (const each of objects.points) {
        const point = writer.place(each);
        if (point === null) continue;
        removed.push({ op: 'RemoveLandscape', point });
        if (replacement !== null)
          removed.push({
            op: 'SetLandscape',
            point,
            landscape: replacement,
            level: REPLACEMENT_SIZE,
            force: REPLACEMENT_FORCED,
          });
      }
    }
    const { sound } = values;
    const heard = sound === null ? undefined : writer.place(sound.point);
    const page = values.page === null ? undefined : writer.page(values.page, names.page);
    const [id] = writer.ruleIds(1) ?? [];
    if (conditions === null || heard === null || page === null || id === undefined) return [];
    const played: ResultLine[] =
      sound === null || heard === undefined ? [] : [{ op: 'PlaySound', sound: sound.sound, point: heard }];
    const shown: ResultLine[] = page === undefined ? [] : [{ op: 'PlayCutscene', page, replay: false }];
    return [{ id, label: names.rule, active: true, conditions, actions: [...removed, ...played, ...shown] }];
  });
}
