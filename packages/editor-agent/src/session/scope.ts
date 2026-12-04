import type { SubMapId } from '@open-northland/data';
import type { MapContent } from '@open-northland/editor/model';

/** The word a call names the main map by. */
export const MAIN_SCOPE = 'main';
/** Joins a scope and an id in a map with sub-maps: `s1:r12`. */
const QUALIFIER = ':';

export type ScopeRefusalCode = 'scopeRequired' | 'unknownScope' | 'otherScope';

export interface ScopeRefusal {
  readonly code: ScopeRefusalCode;
  readonly message: string;
}

export type ScopeAnswer =
  | { readonly ok: true; readonly scope: SubMapId | null }
  | { readonly ok: false; readonly refusal: ScopeRefusal };

export type IdAnswer =
  | { readonly ok: true; readonly id: string }
  | { readonly ok: false; readonly refusal: ScopeRefusal };

/** How a response names `scope`. */
export const scopeName = (scope: SubMapId | null): string => scope ?? MAIN_SCOPE;

/** `"main", "s1"`: the scopes a call may name. */
export const scopeNames = (map: MapContent): string =>
  [MAIN_SCOPE, ...map.subMaps.keys()].map((name) => `"${name}"`).join(', ');

const subMapOf = (map: MapContent, name: string): SubMapId | undefined =>
  [...map.subMaps.keys()].find((id) => id === name);

/** The scope a call names; a map with sub-maps needs it named. */
export function resolveScope(map: MapContent, written: string | undefined): ScopeAnswer {
  if (written === undefined) {
    if (map.subMaps.size === 0) return { ok: true, scope: null };
    const message = `This map has sub-maps: pass scope, one of ${scopeNames(map)}.`;
    return { ok: false, refusal: { code: 'scopeRequired', message } };
  }
  if (written === MAIN_SCOPE) return { ok: true, scope: null };
  const subMap = subMapOf(map, written);
  if (subMap !== undefined) return { ok: true, scope: subMap };
  const message = `No scope "${written}". Scopes: ${scopeNames(map)}.`;
  return { ok: false, refusal: { code: 'unknownScope', message } };
}

/** `id` as a response prints it: qualified by its scope only when the map has sub-maps. */
export function qualifiedId(map: MapContent, scope: SubMapId | null, id: string): string {
  return map.subMaps.size === 0 ? id : `${scopeName(scope)}${QUALIFIER}${id}`;
}

/** The scope and the id of a qualified id, `s1:r12`; null for a bare one. */
export function splitQualified(written: string): { readonly scope: string; readonly id: string } | null {
  const at = written.indexOf(QUALIFIER);
  return at < 0 ? null : { scope: written.slice(0, at), id: written.slice(at + QUALIFIER.length) };
}

/** Why the qualifier of `written` names no scope of `map`: a map without sub-maps takes bare ids only.
 *  Null for a bare id or one qualified by a scope the map has. */
export function unknownQualifier(
  map: MapContent,
  written: string,
): (ScopeRefusal & { readonly code: 'unknownScope' }) | null {
  const split = splitQualified(written);
  if (split === null) return null;
  if (map.subMaps.size === 0) {
    const message = `got "${written}". This map has no sub-maps: write ids bare, "${split.id}".`;
    return { code: 'unknownScope', message };
  }
  if (split.scope === MAIN_SCOPE || subMapOf(map, split.scope) !== undefined) return null;
  const message = `got "${written}"; the map has no scope "${split.scope}". Scopes: ${scopeNames(map)}.`;
  return { code: 'unknownScope', message };
}

/** The bare id of `written`, an id of `scope` given bare or qualified; one qualified by another scope
 *  is refused. */
export function bareId(scope: SubMapId | null, written: string): IdAnswer {
  const split = splitQualified(written);
  if (split === null) return { ok: true, id: written };
  const named = split.scope;
  if (named === scopeName(scope)) return { ok: true, id: split.id };
  const message = `${written} belongs to scope "${named}", not "${scopeName(scope)}". Call again with that scope.`;
  return { ok: false, refusal: { code: 'otherScope', message } };
}
