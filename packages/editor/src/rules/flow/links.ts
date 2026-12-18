import type { Rule, RuleId, ScriptDocument, TributeId } from '@open-northland/map-format';
import { LINK_KINDS, type LinkKind, linkKindOf } from '../script/rule-links.js';
import { tributeLines } from '../script/thing-lines.js';
import { ASK, type ScriptIndex } from '../script/used-by.js';

/** How one rule leads to another: a rule link, or `tribute`, an action of `from` opening a tribute
 *  whose payment a condition of `to` waits for. */
export type FlowLinkKind = LinkKind | 'tribute';
export const FLOW_LINK_KINDS: readonly FlowLinkKind[] = [...LINK_KINDS, 'tribute'];

/** A link between two different rules, read cause to effect: a `waits` link runs from the rule waited
 *  for to the waiting rule. `skipped`: a rule holding one of its lines is one the game leaves out. */
export interface LineLink {
  readonly from: RuleId;
  readonly to: RuleId;
  readonly kind: FlowLinkKind;
  readonly skipped: boolean;
}

/** A tribute too widely opened and paid for pairwise links: a rule that opens it or waits for its
 *  payment. */
export interface TributeEnd {
  readonly tribute: TributeId;
  readonly role: 'opens' | 'paid';
}

export interface ReadLinks {
  /** Each (from, to, kind) once. */
  readonly links: readonly LineLink[];
  /** Per rule, the tributes it opens or waits for that link no pair of rules. */
  readonly tributeEnds: ReadonlyMap<RuleId, readonly TributeEnd[]>;
  readonly switchesItselfOn: ReadonlySet<RuleId>;
  readonly switchesItselfOff: ReadonlySet<RuleId>;
  /** Per rule the game plays, the other rules its actions bring into play: switch on or run the actions of. */
  readonly bringsIn: ReadonlyMap<RuleId, readonly RuleId[]>;
  /** Per rule the game plays, the other rules its conditions ask after with `ruleHolds`. */
  readonly asks: ReadonlyMap<RuleId, readonly RuleId[]>;
}

/** The links among `rules`, the script's rules in run order, which `index` indexes. A tribute links
 *  each rule that opens it to each other rule that waits for its payment while those pairs number at
 *  most `tributePairs`; past that it links none and stands on those rules as a `TributeEnd`. */
export function readLinks(
  script: ScriptDocument,
  index: ScriptIndex,
  rules: readonly Rule[],
  tributePairs: number,
): ReadLinks {
  const links: LineLink[] = [];
  const listed = new Set<string>();
  const add = (link: LineLink): void => {
    const key = `${link.from} ${link.to} ${link.kind}`;
    if (listed.has(key)) return;
    listed.add(key);
    links.push(link);
  };
  const switchesItselfOn = new Set<RuleId>();
  const switchesItselfOff = new Set<RuleId>();
  const bringsIn = new Map<RuleId, RuleId[]>();
  const asks = new Map<RuleId, RuleId[]>();
  const tributeEnds = new Map<RuleId, TributeEnd[]>();

  for (const { id } of rules) {
    for (const use of index.usesOf(id)) {
      if (use.where !== 'line') continue;
      const kind = linkKindOf(index, use);
      if (kind === undefined) continue;
      if (use.rule === id) {
        if (kind === 'on') switchesItselfOn.add(id);
        if (kind === 'off') switchesItselfOff.add(id);
        continue;
      }
      if (!use.skipped && (kind === 'on' || kind === 'runs')) listUnder(bringsIn, use.rule, id);
      if (!use.skipped && use.kind === ASK) listUnder(asks, use.rule, id);
      const [from, to] = kind === 'waits' ? [id, use.rule] : [use.rule, id];
      add({ from, to, kind, skipped: use.skipped });
    }
  }

  for (const { id } of script.tributes) {
    const lines = tributeLines(index, id);
    const payers = lines.get('paid') ?? [];
    const openers = lines.get('opens') ?? [];
    const payerRules = new Set(payers.map((line) => line.rule));
    const openerRules = new Set(openers.map((line) => line.rule));
    // A rule that opens the tribute and waits for its payment links no pair with itself.
    let both = 0;
    for (const rule of openerRules) if (payerRules.has(rule)) both += 1;
    if (openerRules.size * payerRules.size - both > tributePairs) {
      for (const rule of openerRules) listUnder(tributeEnds, rule, { tribute: id, role: 'opens' });
      for (const rule of payerRules) listUnder(tributeEnds, rule, { tribute: id, role: 'paid' });
      continue;
    }
    for (const opener of openers) {
      for (const payer of payers) {
        if (opener.rule === payer.rule) continue;
        add({ from: opener.rule, to: payer.rule, kind: 'tribute', skipped: opener.skipped || payer.skipped });
      }
    }
  }
  return { links, tributeEnds, switchesItselfOn, switchesItselfOff, bringsIn, asks };
}

function listUnder<Value>(lists: Map<RuleId, Value[]>, key: RuleId, value: Value): void {
  const list = lists.get(key);
  if (list === undefined) lists.set(key, [value]);
  else list.push(value);
}
