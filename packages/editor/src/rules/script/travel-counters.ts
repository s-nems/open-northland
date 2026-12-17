import type { SubMapId } from '@open-northland/data';
import {
  type ActionLine,
  MAX_RULE_LINES,
  type RuleId,
  type ScriptDocument,
  type SharedCounter,
  type SharedCounterId,
} from '@open-northland/map-format';
import { type MapContent, scopeOfDocument } from '../../model/index.js';
import { ruleStep, type ScriptEdit } from './edit.js';
import { inserted, ruleOf, withRule } from './rules.js';
import { counterLines, goalUses, planUses } from './thing-lines.js';
import type { ScriptIndex } from './used-by.js';

/** An action that leaves for another map whose rules read shared counters no action before it sets. */
export interface TravelCounters {
  /** The journey's place among the rule's actions. */
  readonly at: number;
  /** The map it leaves for: a sub-map's id, or null for the one that started this map. */
  readonly to: SubMapId | null;
  readonly counters: readonly SharedCounter[];
}

/** What an action does that writes a counter. */
const WRITES: ReadonlySet<string> = new Set<ActionLine['kind']>(['setCounter', 'addToCounter']);

/**
 * The journeys of rule `id` of `script`, each with the shared counters the rules of the map it leaves for
 * compare, read or show and no earlier action of the rule writes. A journey back reads as one to the main
 * map, where most sub-maps start from. `indexOf` gives a map's index.
 */
export function travelCounters(
  map: MapContent,
  script: ScriptDocument,
  id: RuleId,
  indexOf: (scope: MapContent['main']) => ScriptIndex,
): readonly TravelCounters[] {
  const shared = map.main.script.sharedCounters ?? [];
  if (shared.length === 0) return [];
  const { actions } = ruleOf(script, id);
  const written = new Set<string | null>();
  const journeys: TravelCounters[] = [];
  for (const [at, line] of actions.entries()) {
    if ('counter' in line && WRITES.has(line.kind)) written.add(line.counter);
    if (line.kind !== 'travelToMap' && line.kind !== 'returnToMainMap') continue;
    // A separate map shares nothing with this one.
    const to = line.kind === 'returnToMainMap' ? null : line.map;
    if (line.kind === 'travelToMap' && typeof to !== 'string') continue;
    const scope = to === null ? map.main : [...map.subMaps.values()].find(({ subMap }) => subMap === to);
    if (scope === undefined || scope.subMap === scopeOfDocument(script)) continue;
    const index = indexOf(scope);
    const counters = shared.filter(({ id }) => !written.has(id) && readIn(index, id));
    if (counters.length > 0) journeys.push({ at, to: scope.subMap, counters });
  }
  return journeys;
}

/** Whether a rule or a computer plan of the script of `index` reads counter `id`. */
function readIn(index: ScriptIndex, id: SharedCounterId): boolean {
  const lines = counterLines(index, id);
  return (
    (['compares', 'reads', 'shows'] as const).some((role) => lines.has(role)) ||
    goalUses(index, id).length > 0 ||
    planUses(index, id).length > 0
  );
}

/** Rule `rule` with an action that sets `counter`, its value still to fill in, before action `at`. */
export function setBeforeTravel(
  script: ScriptDocument,
  rule: RuleId,
  at: number,
  counter: SharedCounterId,
): ScriptEdit {
  const line: ActionLine = { kind: 'setCounter', counter, value: null };
  return {
    base: script,
    script: withRule(script, rule, (held) => ({
      ...held,
      actions: inserted(held.actions, at, line, MAX_RULE_LINES),
    })),
    step: ruleStep('newAction'),
    parts: ['rules'],
  };
}
