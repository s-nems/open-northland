import type { SubMapId } from '../../schema/maps/ids.js';
import { type FindingPath, type MapRefusal, refusal } from './findings.js';

/** A `StartSubMission` of a sub-map's script: the sub-map holding it, the listed sub-map it starts,
 *  and the path of its `map` field. */
export interface SubMapStart {
  readonly from: SubMapId;
  readonly to: string;
  readonly path: FindingPath;
}

/**
 * The refusals of sub-map starts that lead back to the sub-map holding them: a start of its own
 * sub-map, and a start of one whose own starts reach back to it. Each start nests a sub-mission in
 * the running one, so a loop nests without end. The work is bounded by the listed sub-maps, whatever
 * the number of starts.
 */
export function subMapLoopRefusals(starts: readonly SubMapStart[]): MapRefusal[] {
  const reachedFrom = subMapReach(starts);
  return starts.flatMap(({ from, to, path }) => {
    const at = { document: 'script', subMap: from } as const;
    if (to === from) return [refusal('references.subMapStartsItself', at, path, {})];
    return reachedFrom(to).has(from) ? [refusal('references.subMapCycle', at, path, { id: to })] : [];
  });
}

/** The sub-maps the starts of a sub-map reach, its own starts and theirs on, each answer kept: a sub-map
 *  that reaches the one starting it closes a loop. */
export function subMapReach(
  starts: readonly Pick<SubMapStart, 'from' | 'to'>[],
): (start: string) => ReadonlySet<string> {
  const next = new Map<string, Set<string>>();
  for (const { from, to } of starts) {
    const targets = next.get(from) ?? new Set<string>();
    targets.add(to);
    next.set(from, targets);
  }
  const reached = new Map<string, ReadonlySet<string>>();
  const reachedFrom = (start: string): ReadonlySet<string> => {
    const known = reached.get(start);
    if (known !== undefined) return known;
    const seen = new Set<string>();
    const queue = [start];
    for (let node = queue.pop(); node !== undefined; node = queue.pop()) {
      for (const target of next.get(node) ?? []) {
        if (seen.has(target)) continue;
        seen.add(target);
        queue.push(target);
      }
    }
    reached.set(start, seen);
    return seen;
  };
  return reachedFrom;
}
