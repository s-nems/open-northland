import type { RuleId, ScriptDocument } from '@open-northland/data/map-format';
import { deleteRules, type ScriptIndex } from '@open-northland/editor/rules';

/** A line of another rule that names a rule about to be deleted. */
export interface NamingLine {
  readonly rule: RuleId;
  readonly list: 'conditions' | 'actions';
  readonly index: number;
}

/** What deleting rules does beyond them (UI.md "Rule list", „Usuń”). */
export interface Deletion {
  readonly rules: readonly RuleId[];
  /** The lines of other rules that name one of them, in run order, each once. */
  readonly lines: readonly NamingLine[];
  /** Were those lines removed too: the rules left without a condition, which then fire as soon as they
   *  are on, and those that then never fire, as only one of no conditions may hold. */
  readonly firesAtOnce: readonly RuleId[];
  readonly neverFires: readonly RuleId[];
}

export function deletionOf(script: ScriptDocument, index: ScriptIndex, rules: readonly RuleId[]): Deletion {
  const deleted: ReadonlySet<RuleId> = new Set(rules);
  const seen = new Set<string>();
  const lines: NamingLine[] = [];
  for (const id of rules) {
    for (const use of index.usesOf(id)) {
      if (use.where !== 'line' || deleted.has(use.rule)) continue;
      const key = `${use.rule} ${use.list} ${use.index}`;
      if (seen.has(key)) continue;
      seen.add(key);
      lines.push({ rule: use.rule, list: use.list, index: use.index });
    }
  }
  const run = (id: RuleId) => index.rule(id)?.run ?? 0;
  lines.sort(
    (a, b) =>
      run(a.rule) - run(b.rule) || (a.list === b.list ? a.index - b.index : a.list === 'conditions' ? -1 : 1),
  );
  const { withoutConditions } = deleteRules(script, rules, 'remove');
  const fires = (id: RuleId) => index.rule(id)?.rule.require !== 'any';
  return {
    rules,
    lines,
    firesAtOnce: withoutConditions.filter(fires),
    neverFires: withoutConditions.filter((id) => !fires(id)),
  };
}
