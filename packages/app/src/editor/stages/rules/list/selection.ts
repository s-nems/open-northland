import type { RuleId } from '@open-northland/data/map-format';
import type { ScriptIndex } from '@open-northland/editor/rules';
import type { RowPick } from './list.js';

/** The rule open in the list and the bulk selection, which follow the script as rules go. */
export interface RuleSelection {
  readonly picked: ReadonlySet<RuleId>;
  open(): RuleId | null;
  /** Open rule `id`, the bulk selection kept. */
  openRule(id: RuleId | null): void;
  /** Open rule `id` alone: the bulk selection ends. */
  only(id: RuleId | null): void;
  /** Open copy `copy` alone; the rule it was copied from, `source`, opens again when the copy goes. */
  copied(copy: RuleId, source: RuleId): void;
  /** A plain click opens a rule and ends the bulk selection; Ctrl adds or takes one rule, the open one
   *  joining with the first; Shift takes the range from the open rule. */
  pick(rule: RuleId, pick: RowPick, order: () => readonly RuleId[]): void;
  add(ids: readonly RuleId[]): void;
  replace(ids: readonly RuleId[]): void;
  drop(ids: readonly RuleId[]): void;
  clear(): void;
  inOrder(order: readonly RuleId[]): RuleId[];
  /** Rules the script lost leave the selection; whether the open rule went. */
  settle(): boolean;
  follow(order: readonly RuleId[]): void;
}

export function createRuleSelection(index: ScriptIndex): RuleSelection {
  let selected: RuleId | null = null;
  const picked = new Set<RuleId>();
  /** The rules beside the open one in run order, which open when it goes. */
  let beside: { readonly before: RuleId | undefined; readonly after: RuleId | undefined } = {
    before: undefined,
    after: undefined,
  };
  /** The rule each copy the author made was copied from, which opens again when the copy goes. */
  const copiedFrom = new Map<RuleId, RuleId>();
  const only = (id: RuleId | null): void => {
    selected = id;
    picked.clear();
  };
  return {
    picked,
    open: () => selected,
    openRule(id) {
      selected = id;
    },
    only,
    copied(copy, source) {
      copiedFrom.set(copy, source);
      only(copy);
    },
    pick(rule, pick, order) {
      switch (pick) {
        case 'select':
          only(rule);
          break;
        case 'add':
          picked.add(rule);
          break;
        case 'toggle':
          if (picked.size === 0 && selected !== null && selected !== rule) picked.add(selected);
          if (!picked.delete(rule)) picked.add(rule);
          break;
        case 'range': {
          const shown = order();
          const from = selected === null ? -1 : shown.indexOf(selected);
          const to = shown.indexOf(rule);
          if (from < 0) picked.add(rule);
          else for (const each of shown.slice(Math.min(from, to), Math.max(from, to) + 1)) picked.add(each);
          break;
        }
      }
    },
    add(ids) {
      for (const id of ids) picked.add(id);
    },
    replace(ids) {
      picked.clear();
      for (const id of ids) picked.add(id);
    },
    drop(ids) {
      for (const id of ids) picked.delete(id);
    },
    clear: () => picked.clear(),
    inOrder: (order) => order.filter((each) => picked.has(each)),
    settle() {
      for (const id of picked) if (index.rule(id) === undefined) picked.delete(id);
      if (selected === null || index.rule(selected) !== undefined) return false;
      const next = [copiedFrom.get(selected), beside.after, beside.before].find(
        (id) => id !== undefined && index.rule(id) !== undefined,
      );
      selected = next ?? null;
      return true;
    },
    follow(order) {
      const at = selected === null ? -1 : order.indexOf(selected);
      beside = { before: order[at - 1], after: at < 0 ? undefined : order[at + 1] };
    },
  };
}
