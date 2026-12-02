import type { SubMapId } from '@open-northland/data';
import type { Rule } from '@open-northland/data/map-format';
import { createHistory, type History } from '../../src/history/index.js';
import { type MapModel, openMapModel, scopeOf } from '../../src/model/index.js';
import { groundRules } from '../../src/terrain/ground-rules.js';
import { openedFixture } from '../fixtures/map.js';
import { GROUND_TRANSITIONS, GROUND_VIEW } from './ground.js';

export const RULES = groundRules(GROUND_VIEW, GROUND_TRANSITIONS);
/** A ground of the fixture's rules that a tool paints. */
export const GROUND = 'mud 2x2';

/** A rule `id` that starts sub-map `to` at once. */
export function startRule(id: Rule['id'], to: SubMapId): Rule {
  return {
    id,
    active: true,
    require: 'all',
    conditions: [{ kind: 'always' }],
    actions: [{ kind: 'travelToMap', map: to }],
  };
}

/** The fixture's model and a history, the scope `subMap`'s first folder holding `rules`. */
export function mapWithRules(rules: ReadonlyMap<SubMapId | null, readonly Rule[]>): {
  readonly model: MapModel;
  readonly history: History;
} {
  const model = openMapModel(openedFixture().map);
  for (const [subMap, held] of rules) {
    const { script } = scopeOf(model, subMap);
    const [first, ...others] = script.folders;
    if (first === undefined) throw new Error('the fixture script holds a folder');
    const folders = [{ ...first, rules: [...first.rules, ...held] }, ...others];
    model.setDocument(subMap, 'script', { ...script, folders }, ['rules']);
  }
  return { model, history: createHistory() };
}
