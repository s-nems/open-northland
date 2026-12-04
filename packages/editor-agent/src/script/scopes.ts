import type { SubMapId } from '@open-northland/data';
import { type MapContent, scopeOf } from '@open-northland/editor/model';
import type { Rule } from '@open-northland/map-format';

/** A rule and the scope whose script holds it. */
export interface ScopedRule {
  readonly scope: SubMapId | null;
  readonly rule: Rule;
}

/** The rules of `scope` in run order. */
export const rulesOf = (model: MapContent, scope: SubMapId | null): readonly Rule[] =>
  scopeOf(model, scope).script.folders.flatMap((folder) => folder.rules);

/** Every rule of every scope with its scope, main first. */
export function everyRule(model: MapContent): readonly ScopedRule[] {
  const scopes: (SubMapId | null)[] = [null, ...model.meta.subMaps.map(({ id }) => id)];
  return scopes.flatMap((scope) => rulesOf(model, scope).map((rule) => ({ scope, rule })));
}
