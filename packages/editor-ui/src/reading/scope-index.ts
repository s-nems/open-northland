import type { MapScopeModel } from '@open-northland/editor/model';
import { type ScriptIndex, scriptIndex } from '@open-northland/editor/rules';

const INDEXES = new WeakMap<MapScopeModel, ScriptIndex>();

/** The index of a map another one is read beside, which catches up with its script at each question. */
export function scopeIndex(scope: MapScopeModel): ScriptIndex {
  const index = INDEXES.get(scope) ?? scriptIndex(scope);
  INDEXES.set(scope, index);
  return index;
}
