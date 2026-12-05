import type { Seat } from '@open-northland/data';
import type { RuleId, ScriptDocument } from '@open-northland/map-format';
import { deleteRules } from './delete.js';
import { computerUsers } from './thing-lines.js';
import type { ScriptIndex } from './used-by.js';

/** A line of another rule that names a rule about to be deleted. */
export interface NamingLine {
  readonly rule: RuleId;
  readonly list: 'conditions' | 'actions';
  readonly index: number;
}

/** What deleting rules does beyond them. */
export interface Deletion {
  readonly rules: readonly RuleId[];
  /** The lines of other rules that name one of them, in run order, each once. */
  readonly lines: readonly NamingLine[];
  /** The seats whose computer plan names one of them, in seat order: their fields stay empty. */
  readonly plans: readonly Seat[];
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
  const plans = [...new Set(rules.flatMap((id) => computerUsers(index, id)))].sort((a, b) => a - b);
  return {
    rules,
    lines,
    plans,
    firesAtOnce: withoutConditions.filter(fires),
    neverFires: withoutConditions.filter((id) => !fires(id)),
  };
}
