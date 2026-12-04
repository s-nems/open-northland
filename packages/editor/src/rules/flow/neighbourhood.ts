import type { RuleId } from '@open-northland/map-format';
import type { FlowCard, FlowLink, RuleFlow } from './flow.js';

/** Editor design values: how many links away from a focused rule its neighbourhood reaches, and the
 *  most rules it shows, the focused one among them. */
const NEIGHBOURHOOD_LINKS = 2;
const NEIGHBOURHOOD_MOST = 60;

/** A rule and the rules near it, as a flow of their own. */
export interface Neighbourhood {
  readonly rule: RuleId;
  /** The step columns that hold one of them, in order, then the never column; every link among them
   *  draws as a line, so their cards count no bundled links. */
  readonly flow: RuleFlow;
  /** Its first step column is the script's first. */
  readonly startKept: boolean;
  /** The rules within reach that `most` left out. */
  readonly leftOut: number;
}

/**
 * The rules within `reach` links of `rule` in `flow`, either direction, any kind, bundled links too.
 * Nearer rules come first and, as near, the earlier in the flow; past `most` rules the farthest are
 * left out and counted, so a hub's neighbourhood never quietly grows to the whole script.
 */
export function flowNeighbourhood(
  flow: RuleFlow,
  rule: RuleId,
  most = NEIGHBOURHOOD_MOST,
  reach = NEIGHBOURHOOD_LINKS,
): Neighbourhood {
  const near = new Map<RuleId, RuleId[]>();
  const file = (from: RuleId, to: RuleId): void => {
    const list = near.get(from);
    if (list === undefined) near.set(from, [to]);
    else list.push(to);
  };
  for (const link of flow.links) {
    file(link.from, link.to);
    file(link.to, link.from);
  }
  const rank = new Map<RuleId, number>();
  for (const id of [...flow.steps.flat(), ...flow.never]) rank.set(id, rank.size);
  const byRank = (a: RuleId, b: RuleId): number => (rank.get(a) ?? 0) - (rank.get(b) ?? 0);

  const within: RuleId[] = [rule];
  const seen = new Set<RuleId>(within);
  let ring: RuleId[] = [rule];
  for (let step = 0; step < reach && ring.length > 0; step += 1) {
    const next: RuleId[] = [];
    for (const id of ring)
      for (const other of near.get(id) ?? []) {
        if (seen.has(other)) continue;
        seen.add(other);
        next.push(other);
      }
    next.sort(byRank);
    within.push(...next);
    ring = next;
  }
  const kept = new Set(within.slice(0, Math.max(1, most)));
  return { rule, ...partOf(flow, kept), leftOut: within.length - kept.size };
}

/** The part of `flow` that `kept` holds, its columns closed up. */
function partOf(flow: RuleFlow, kept: ReadonlySet<RuleId>): Pick<Neighbourhood, 'flow' | 'startKept'> {
  const held = flow.steps.map((column) => column.filter((id) => kept.has(id)));
  const steps = held.filter((column) => column.length > 0);
  const never = flow.never.filter((id) => kept.has(id));
  const cards = new Map<RuleId, FlowCard>();
  const place = (column: readonly RuleId[], at: number): void => {
    for (const id of column) {
      const card = flow.cards.get(id);
      if (card !== undefined) cards.set(id, { ...card, column: at, hubs: [] });
    }
  };
  steps.forEach(place);
  place(never, steps.length);
  // Closing up empty columns keeps every column's order, so a back link stays one.
  const links = flow.links.flatMap((link): FlowLink[] =>
    kept.has(link.from) && kept.has(link.to) ? [{ ...link, bundledAtFrom: false, bundledAtTo: false }] : [],
  );
  return { flow: { steps, never, links, cards }, startKept: (held[0]?.length ?? 0) > 0 };
}
