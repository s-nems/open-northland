import {
  type PointId,
  ROUTE_NODES_MAX,
  ROUTE_NODES_MIN,
  type RouteId,
  type Rule,
  type RuleId,
  type ScriptDocument,
} from '@open-northland/map-format';
import type { ModelPart } from '../../model/index.js';
import { deleteRules } from './delete.js';
import { ruleStep, type ScriptEdit } from './edit.js';
import { firstNode, placeAtStart } from './places.js';
import { isRouteId, type RouteRefusal } from './routes.js';
import { removedAt, replaced, withRule } from './rules.js';
import { addPlace, type ThingRefusal } from './things.js';

/** The group a line that sends one names. */
type SentGroup = NonNullable<Extract<Rule['actions'][number], { readonly kind: 'sendGroup' }>['group']>;

/** One march of a chain: the line that sends the group and the point it leads to. */
export interface MarchStep {
  readonly rule: RuleId;
  /** The line's index among its rule's actions. */
  readonly line: number;
  readonly point: PointId;
  /** Whether the march is all its rule does, so the rule goes with it when the chain is merged. */
  readonly alone: boolean;
  /** Whether its rule waits for anything, which a merged march no longer does at that point. */
  readonly waits: boolean;
}

/** The marches that lead one group of people or vehicles from point to point: the first, and every
 *  later one of the same group in document order that goes as peacefully as the first. */
export interface MarchChain {
  readonly group: SentGroup;
  /** Whether every march of the chain attacks nothing on the way. */
  readonly peaceful: boolean;
  readonly steps: readonly MarchStep[];
}

/**
 * The chain that starts at line `line` of rule `rule`: that line sending a group of people or vehicles
 * to a point and each later one of the same group that goes as peacefully, later in its rule or in a
 * rule further down. Null for any other line and for a march no later one follows; a march along a
 * route is no step of a chain. Rules may run in another order than they are written, so the author
 * confirms which marches belong to the way.
 */
export function marchChain(script: ScriptDocument, rule: RuleId, line: number): MarchChain | null {
  const moving = new Set<string>(
    script.groups
      .filter((group) => group.kind === 'people' || group.kind === 'vehicles')
      .map((group) => group.id),
  );
  let group: SentGroup | null = null;
  let peaceful = false;
  const steps: MarchStep[] = [];
  for (const folder of script.folders) {
    for (const each of folder.rules) {
      for (const [index, action] of each.actions.entries()) {
        if (action.kind !== 'sendGroup' || action.group === null) continue;
        if (action.destination === null || isRouteId(action.destination)) continue;
        const calm = action.peaceful ?? false;
        if (group === null) {
          if (each.id !== rule || index !== line || !moving.has(action.group)) continue;
          group = action.group;
          peaceful = calm;
        } else if (action.group !== group || calm !== peaceful) continue;
        steps.push({
          rule: each.id,
          line: index,
          point: action.destination,
          alone: each.actions.length === 1,
          waits: each.conditions.length > 0,
        });
      }
    }
  }
  return group === null || steps.length < ROUTE_NODES_MIN ? null : { group, peaceful, steps };
}

/** A chain merged into one march along a new route, or why it stays as it is, the script unchanged. */
export type ChainMerge = ScriptEdit & {
  readonly route: RouteId | null;
  readonly refused: RouteRefusal | ThingRefusal | null;
  /** The rules that went with their only action. */
  readonly removed: readonly RuleId[];
  /** The rules left whose every condition waited for a rule that went, so they wait for nothing now. */
  readonly unconditioned: readonly RuleId[];
};

/**
 * The script with the steps `kept` of `chain` (their indexes, the first step among them) merged: a new
 * route named `label` leads through their points in order, the first march leads along it, the later
 * ones go, and a rule left without an action goes too, with the lines of other rules that named it.
 * What those rules waited for goes with them: the group walks the route without a stop.
 * Two marches to one node in a row make one node of the route.
 */
export function mergeMarchChain(
  script: ScriptDocument,
  chain: MarchChain,
  kept: readonly number[],
  label: string | undefined,
): ChainMerge {
  const step = ruleStep('marchChainMerged');
  const refuse = (refused: RouteRefusal | ThingRefusal): ChainMerge => ({
    base: script,
    script,
    step,
    parts: [],
    route: null,
    refused,
    removed: [],
    unconditioned: [],
  });
  const [head, ...rest] = chain.steps.filter((_, at) => kept.includes(at));
  if (head === undefined || head !== chain.steps[0])
    throw new Error('rules: a merged chain keeps its first march');
  const places = new Map(script.places.map((place) => [place.id, place]));
  const nodes: { hx: number; hy: number }[] = [];
  for (const { point } of [head, ...rest]) {
    const place = places.get(point);
    if (place === undefined) throw new Error(`rules: the script has no point ${point}`);
    const node = firstNode(placeAtStart(place, script.units));
    const last = nodes[nodes.length - 1];
    if (last === undefined || last.hx !== node.hx || last.hy !== node.hy) nodes.push(node);
  }
  if (nodes.length < ROUTE_NODES_MIN) return refuse('routeShort');
  if (nodes.length > ROUTE_NODES_MAX) return refuse('routeFull');
  const added = addPlace(script, { kind: 'route', nodes }, label);
  if (added.id === null) return refuse(added.refused ?? 'noFreeId');
  const route = added.id as RouteId;
  let next = withRule(added.script, head.rule, (rule) => ({
    ...rule,
    actions: replaced(rule.actions, head.line, {
      kind: 'sendGroup',
      group: chain.group,
      destination: route,
      ...(chain.peaceful ? { peaceful: true } : {}),
    }),
  }));
  // From the last line back, so the lines before keep their indexes.
  const later = [...rest].sort((a, b) => b.line - a.line);
  for (const { rule, line } of later)
    next = withRule(next, rule, (held) => ({ ...held, actions: removedAt(held.actions, line) }));
  // A rule that held actions and holds none now goes, and so does one the lines that went with it
  // left empty, as the rule whose last line switched the next one on.
  const held = new Set(
    script.folders.flatMap((folder) =>
      folder.rules.filter((rule) => rule.actions.length > 0).map(({ id }) => id),
    ),
  );
  const parts = new Set<ModelPart>([...added.parts, 'rules']);
  const removed: RuleId[] = [];
  const unconditioned = new Set<RuleId>();
  for (;;) {
    const emptied = next.folders.flatMap((folder) =>
      folder.rules.filter((rule) => held.has(rule.id) && rule.actions.length === 0).map(({ id }) => id),
    );
    if (emptied.length === 0) break;
    const cleared = deleteRules(next, emptied, 'remove');
    next = cleared.script;
    removed.push(...emptied);
    for (const part of cleared.parts) parts.add(part);
    for (const id of cleared.withoutConditions) unconditioned.add(id);
  }
  const gone = new Set(removed);
  return {
    base: script,
    script: next,
    step,
    parts: [...parts],
    route,
    refused: null,
    removed,
    unconditioned: [...unconditioned].filter((id) => !gone.has(id)),
  };
}
