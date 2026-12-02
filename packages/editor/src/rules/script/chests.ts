import { hexDistanceBetween } from '@open-northland/data';
import type { AreaId, RuleId, ScriptDocument } from '@open-northland/data/map-format';
import type { IdRefusal } from '../../model/index.js';
import type { ConditionKind } from '../catalogue.js';
import { ruleStep, type ScriptEdit } from './edit.js';
import { addRuleWith } from './lines.js';
import { setRequire } from './repeat.js';
import { type RulePlace, ruleEdit } from './rules.js';
import { addPlace, type ThingRefusal } from './things.js';
import type { ScriptIndex } from './used-by.js';

/** The condition about an unopened chest in an area, which a rule waiting for none of its conditions
 *  turns into „the chest there was opened”, as the original maps write it. */
const CHEST_LIES = 'chestInArea' satisfies ConditionKind;

/** Hexes round the chest's node the new rule's area reaches: the chest's own node and its neighbours,
 *  so a chest nudged by one node still counts. An editor design value; the original maps use 0 or 1. */
export const CHEST_WATCH_RANGE = 1;

/** A spot of the half-cell lattice. */
interface Spot {
  readonly hx: number;
  readonly hy: number;
}

/** The rules of `script` whose condition „an unopened chest lies in area …” names an area that holds
 *  node `at`, each once, in run order. */
export function chestWatchers(script: ScriptDocument, index: ScriptIndex, at: Spot): RuleId[] {
  const rules = new Set<RuleId>();
  for (const place of script.places) {
    if (place.kind !== 'area' || hexDistanceBetween(place.hx, place.hy, at.hx, at.hy) > place.range) continue;
    for (const use of index.usesOf(place.id))
      if (use.where === 'line' && use.list === 'conditions' && use.kind === CHEST_LIES) rules.add(use.rule);
  }
  const run = (id: RuleId): number => index.rule(id)?.run ?? Number.POSITIVE_INFINITY;
  return [...rules].sort((a, b) => run(a) - run(b));
}

/** The names the new rule and its area take; one a rule cannot carry leaves it unnamed. */
export interface ChestRuleNames {
  readonly rule: string | undefined;
  readonly area: string | undefined;
}

/**
 * The script with a new area of {@link CHEST_WATCH_RANGE} round the chest on node `at` and a new rule at
 * `place` that fires once no unopened chest lies in it: the condition „an unopened chest lies in the
 * area” and „none of the conditions” hold, on at the start and without results, which the author adds.
 * One undo step; refused, the script as it was, once the area or rule ids or the places ran out.
 */
export function addChestOpenedRule(
  script: ScriptDocument,
  place: RulePlace,
  at: Spot,
  names: ChestRuleNames,
): ScriptEdit & { readonly rule: RuleId | null; readonly refused: ThingRefusal | IdRefusal | null } {
  const step = ruleStep('chestRule');
  const area = addPlace(script, { kind: 'area', hx: at.hx, hy: at.hy, range: CHEST_WATCH_RANGE }, names.area);
  if (area.id === null) return { ...ruleEdit(script, script, step), rule: null, refused: area.refused };
  const line = { list: 'conditions', line: { kind: CHEST_LIES, area: area.id as AreaId } } as const;
  const made = addRuleWith(area.script, place, names.rule, line, 'chestRule');
  if (made.rule === null) return { ...ruleEdit(script, script, step), rule: null, refused: made.refused };
  const waiting = setRequire(made.script, made.rule, 'none');
  return { ...ruleEdit(script, waiting.script, step), rule: made.rule, refused: null };
}
