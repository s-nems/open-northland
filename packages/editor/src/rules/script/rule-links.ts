import type { Group, Place, RuleId } from '@open-northland/map-format';
import type { SentenceNames } from '../sentences/values.js';
import type { LineUse } from './thing-lines.js';
import type { ScriptIndex } from './used-by.js';

/** How another rule's line names a rule: it switches the rule on, runs its actions, switches it off,
 *  shows it in the mission objectives, or waits for it. */
export type LinkKind = 'on' | 'runs' | 'off' | 'shown' | 'waits';
export const LINK_KINDS: readonly LinkKind[] = ['on', 'runs', 'off', 'shown', 'waits'];

/** Another rule that names the opened one, and whether the game leaves it out. */
export interface RuleLink {
  readonly rule: RuleId;
  readonly skipped: boolean;
}

/** The actions that name a rule; every condition that names one waits for it. A rule drawn among others
 *  is switched on as one named alone is. */
const ACTION_LINKS: Readonly<Record<string, LinkKind>> = {
  switchOnRule: 'on',
  switchOnRandomRules: 'on',
  runRuleActions: 'runs',
  switchOffRule: 'off',
  setRuleVisible: 'shown',
};

/** How line `use` of the script `index` indexes, which names a rule, links to it; undefined for a line
 *  that names it otherwise, as one that hides it from the mission objectives. */
export function linkKindOf(index: ScriptIndex, use: LineUse): LinkKind | undefined {
  if (use.list === 'conditions') return 'waits';
  const kind = ACTION_LINKS[use.kind];
  if (kind !== 'shown') return kind;
  const line = index.rule(use.rule)?.rule.actions[use.index];
  return line?.kind === 'setRuleVisible' && line.visible ? kind : undefined;
}

/** The rules whose lines name rule `id`, by how they name it, each
 *  once and in run order; its own lines are left out. */
export function ruleLinks(index: ScriptIndex, id: RuleId): ReadonlyMap<LinkKind, readonly RuleLink[]> {
  const links = new Map<LinkKind, RuleLink[]>();
  for (const use of index.usesOf(id)) {
    if (use.where !== 'line' || use.rule === id) continue;
    const kind = linkKindOf(index, use);
    if (kind === undefined) continue;
    const listed = links.get(kind) ?? [];
    if (!listed.some((link) => link.rule === use.rule)) listed.push({ rule: use.rule, skipped: use.skipped });
    links.set(kind, listed);
  }
  return links;
}

/** The rules the game plays whose action shows rule `id` in the mission objectives, each once and in
 *  run order; its own lines are left out. */
export function shownBy(index: ScriptIndex, id: RuleId): readonly RuleId[] {
  const rules: RuleId[] = [];
  for (const use of index.usesOf(id)) {
    if (use.where !== 'line' || use.rule === id || use.skipped) continue;
    if (linkKindOf(index, use) === 'shown' && !rules.includes(use.rule)) rules.push(use.rule);
  }
  return rules;
}

/** The rules whose action hides rule `id` from the mission objectives, each once and in run order; its
 *  own lines are left out. A hide line is no link of the flow, so `ruleLinks` leaves it out. */
export function hiddenBy(index: ScriptIndex, id: RuleId): readonly RuleLink[] {
  const rules: RuleLink[] = [];
  for (const use of index.usesOf(id)) {
    if (use.where !== 'line' || use.rule === id || use.list !== 'actions') continue;
    const line = index.rule(use.rule)?.rule.actions[use.index];
    if (line?.kind !== 'setRuleVisible' || line.visible) continue;
    if (!rules.some((link) => link.rule === use.rule)) rules.push({ rule: use.rule, skipped: use.skipped });
  }
  return rules;
}

/** A place or a group a rule names. */
export type UsedThing =
  | { readonly kind: 'place'; readonly place: Place }
  | { readonly kind: 'group'; readonly group: Group };

/** The places and groups rule `id` names, each once, in the order of its lines: „Używa:”. */
export function usedThings(index: ScriptIndex, names: SentenceNames, id: RuleId): readonly UsedThing[] {
  return index.namedBy(id).flatMap((referent): UsedThing[] => {
    if (typeof referent !== 'string') return [];
    const place = names.place(referent);
    if (place !== undefined) return [{ kind: 'place', place }];
    const group = names.group(referent);
    return group === undefined ? [] : [{ kind: 'group', group }];
  });
}
