import type { Rule, RuleId } from '@open-northland/map-format';

/** How a rule comes into play: on at the start, switched on by a rule of the column before, asked
 *  after (see `placeRules`), or never. */
export type FlowEntry = 'start' | 'switched' | 'asked' | 'never';

export interface Placement {
  readonly column: number;
  readonly entry: FlowEntry;
}

export interface Placements {
  /** How many step columns there are; the never-switched-on column comes after them. */
  readonly steps: number;
  /** A rule outside the script reads as never in play. */
  of(id: RuleId): Placement;
}

/**
 * The column of each of `rules`: rules on at the start in column 0, then breadth first, each rule in the
 * column after the first rule that switches it on (`switchesOn`). A rule without actions that a rule in
 * play asks after (`asks`) sits in column 0: the game judges its conditions at each question, whatever
 * its switch. The rest never come into play and sit after the steps. Column 0 stands while the script
 * holds a rule, even with none on at the start, so a rule can be moved into it.
 */
export function placeRules(
  rules: readonly Rule[],
  switchesOn: ReadonlyMap<RuleId, readonly RuleId[]>,
  asks: ReadonlyMap<RuleId, readonly RuleId[]>,
): Placements {
  const placed = new Map<RuleId, Placement>();
  let frontier = rules.filter((rule) => rule.active).map((rule) => rule.id);
  for (const id of frontier) placed.set(id, { column: 0, entry: 'start' });
  const inPlay = [...frontier];
  let steps = rules.length > 0 ? 1 : 0;
  while (frontier.length > 0) {
    const next: RuleId[] = [];
    for (const id of frontier) {
      for (const target of switchesOn.get(id) ?? []) {
        if (placed.has(target)) continue;
        placed.set(target, { column: steps, entry: 'switched' });
        next.push(target);
      }
    }
    if (next.length > 0) steps += 1;
    inPlay.push(...next);
    frontier = next;
  }

  const withoutActions = new Set(rules.flatMap((rule) => (rule.actions.length === 0 ? [rule.id] : [])));
  for (let at = 0; at < inPlay.length; at += 1) {
    const asker = inPlay[at];
    if (asker === undefined) continue;
    for (const asked of asks.get(asker) ?? []) {
      if (placed.has(asked) || !withoutActions.has(asked)) continue;
      placed.set(asked, { column: 0, entry: 'asked' });
      inPlay.push(asked);
    }
  }

  const never: Placement = { column: steps, entry: 'never' };
  return { steps, of: (id) => placed.get(id) ?? never };
}
