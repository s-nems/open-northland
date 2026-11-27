import type { AreaId, ResultLine, Seat, SubMapId } from '@open-northland/data/map-format';
import type { MapContent } from '../../model/index.js';
import { type Trigger, triggerLines } from './trigger.js';
import { type PlaceChoice, type RecipeEdit, type RecipeWriter, writeRecipe } from './writer.js';

/** What „Odkryj obszar” asks (RULES.md section 5, recipe 7). */
export interface RevealArea {
  readonly player: Seat;
  /** The area revealed, or the whole map. */
  readonly area: PlaceChoice<'area'> | 'wholeMap';
  /** At the start, after a time or once another rule fired. */
  readonly trigger: Extract<Trigger, { readonly kind: 'start' | 'time' | 'rule' }>;
  /** The point the camera moves to after the reveal; null for none. */
  readonly camera: PlaceChoice<'point'> | null;
}

/** The names the recipe writes in the author's language: its folder's and its rule's. */
export interface RevealNames {
  readonly folder: string;
  readonly rule: string;
}

/** „Odkryj obszar”: one rule, on at start, that reveals the area or the whole map to the seat when the
 *  trigger holds, then moves the camera where asked. */
export function revealArea(
  map: MapContent,
  subMap: SubMapId | null,
  values: RevealArea,
  names: RevealNames,
): RecipeEdit {
  return writeRecipe(map, subMap, names.folder, (writer) => {
    const conditions = triggerLines(writer, values.trigger);
    const area = revealedArea(writer, values.area);
    const camera = values.camera === null ? undefined : writer.place(values.camera);
    const [id] = writer.ruleIds(1) ?? [];
    if (conditions === null || area === null || camera === null || id === undefined) return [];
    const moved: ResultLine[] = camera === undefined ? [] : [{ op: 'SetCameraPosition', point: camera }];
    return [
      {
        id,
        label: names.rule,
        active: true,
        conditions,
        actions: [{ op: 'ExploreArea', player: values.player, area }, ...moved],
      },
    ];
  });
}

/** The area a reveal names, made through `writer`, or the whole map; null once the map ran out of room. */
export function revealedArea(
  writer: RecipeWriter,
  area: PlaceChoice<'area'> | 'wholeMap',
): AreaId | 'wholeMap' | null {
  return area === 'wholeMap' ? area : writer.place(area);
}
