import type { SubMapId } from '@open-northland/data';
import { LINE_TARGETS, storedIn, subMapReach } from '@open-northland/data/map-format';
import type { MapContent } from '../model/index.js';
import { forEachTypedLine } from '../rules/script/references.js';

/** Why the script of a sub-map may not start another: it is itself, or the other's starts lead back
 *  to it. Each start nests a sub-mission, so either nests without end, and the game refuses the map. */
type StartLoop = 'itself' | 'loop';

/** Every start of a sub-map in the scripts of `map`'s sub-maps, by the sub-map holding it. */
function subMapStarts(map: MapContent): { readonly from: SubMapId; readonly to: string }[] {
  const starts: { from: SubMapId; to: string }[] = [];
  for (const [from, scope] of map.subMaps) {
    for (const folder of scope.script.folders) {
      for (const rule of folder.rules) {
        forEachTypedLine(rule, ({ line, fields }) => {
          for (const field of fields) {
            const to = storedIn(line, field);
            if (LINE_TARGETS[field.value] === 'subMap' && typeof to === 'string') starts.push({ from, to });
          }
        });
      }
    }
  }
  return starts;
}

/**
 * Why a rule of `from`, the main map (null) or a sub-map, may not start each sub-map, as the game's
 * validator would refuse it: null where the start leads on without coming back. Nothing starts the
 * main map, so its rules may start any sub-map. One pass over the sub-maps' scripts answers every
 * sub-map asked of it.
 */
export function startLoops(map: MapContent, from: SubMapId | null): (to: SubMapId) => StartLoop | null {
  if (from === null) return () => null;
  const reached = subMapReach(subMapStarts(map));
  return (to) => (from === to ? 'itself' : reached(to).has(from) ? 'loop' : null);
}
