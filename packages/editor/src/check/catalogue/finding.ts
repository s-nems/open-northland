import type { SubMapId } from '@open-northland/data/map-format';
import type { CatalogueText, MapContent, MapScopeModel } from '../../model/index.js';
import { type ScriptIndex, scriptIndex } from '../../rules/script/used-by.js';
import type { Finding } from '../checker.js';
import type { FixPlace } from '../fix.js';
import type { EditorCheckId } from '../ids.js';
import { fixAt } from '../places.js';
import type { ProblemSubject } from '../subject.js';

/** The subject `thing` of the main map (null) or sub-map `subMap`. */
export const scopeSubject = (subMap: SubMapId | null, thing: ProblemSubject['thing']): ProblemSubject => ({
  subMap,
  thing,
});

/** The main map's subject `thing`. */
export const mainSubject = (thing: ProblemSubject['thing']): ProblemSubject => scopeSubject(null, thing);

/** The scopes the checks of one script read in turn: the main map, then each sub-map. */
export const scopesOf = (map: MapContent): readonly MapScopeModel[] => [map.main, ...map.subMaps.values()];

/** Each scope's script index, made the first time a check reads the scope and kept while it lives:
 *  a sub-map taken off and put back by an undo is the same scope. */
export function scopeIndexes(): (scope: MapScopeModel) => ScriptIndex {
  const held = new WeakMap<MapScopeModel, ScriptIndex>();
  return (scope) => {
    const known = held.get(scope);
    if (known !== undefined) return known;
    const made = scriptIndex(scope);
    held.set(scope, made);
    return made;
  };
}

/** The whole map as a subject. */
export const MAP_SUBJECT: ProblemSubject = mainSubject({ kind: 'map' });

/** A finding of editor check `check` with the sentence `key` under `check.problems` and the control
 *  that shows `to`, or fills its field when `fills`. */
export function finding(
  map: MapContent,
  check: EditorCheckId,
  subject: ProblemSubject,
  message: { readonly key: string; readonly params?: CatalogueText['params'] },
  to: FixPlace | null,
  fills = false,
): Finding {
  return {
    check,
    subject,
    message: { key: `check.problems.${message.key}`, params: message.params ?? {} },
    fix: to === null ? null : fixAt(map, subject.subMap, to, fills),
  };
}
