import type { Seat } from '@open-northland/data';
import {
  type AreaId,
  type PointId,
  type Rule,
  type RuleId,
  type ScriptDocument,
  THIS_SEAT,
} from '@open-northland/map-format';
import { ruleStep, type ScriptEdit } from './edit.js';
import { rewritten, ruleEdit, withRule } from './rules.js';

/** The lists of a script whose things each seat may have one of. */
const SEAT_LISTS = ['counters', 'groups', 'tributes', 'places'] as const;

/** A half-cell node. */
interface Node {
  readonly hx: number;
  readonly hy: number;
}

/** The seats `held`, what a line of `rule` holds as its seat, stands for: each seat the rule runs for
 *  where it is the rule's own. */
export const seatsHeld = <Held>(rule: Rule, held: Held): readonly (Held | Seat)[] =>
  held === THIS_SEAT ? (rule.seats ?? []) : [held];

/** Rule `id` run for each of `seats`, in ascending order, or once for none. The lines keep what they
 *  name: one that names the rule's own seat in a rule that runs once is the check's to report. */
export function setRuleSeats(script: ScriptDocument, id: RuleId, seats: readonly Seat[]): ScriptEdit {
  const listed = [...new Set(seats)].sort((a, b) => a - b);
  const next = withRule(script, id, (rule) => {
    const held = rule.seats ?? [];
    if (held.length === listed.length && held.every((seat, at) => seat === listed[at])) return rule;
    const { seats: _, ...once } = rule;
    return listed.length === 0 ? once : { ...once, seats: listed };
  });
  return ruleEdit(script, next, ruleStep(listed.length === 0 ? 'ruleOnce' : 'ruleSeats'));
}

/**
 * Counter, group, tribute, point or area `id` as one for each seat, or as one thing again. A place
 * that becomes one place again loses the nodes of its seats. Throws for a counter that gives an option,
 * which each seat's own cannot, and for a square.
 */
export function setPerSeat(script: ScriptDocument, id: string, perSeat: boolean): ScriptEdit {
  let next = script;
  for (const list of SEAT_LISTS) {
    const rows = script[list];
    if (rows === undefined) continue;
    const changed = rewritten([...rows], (row) => {
      if (row.id !== id || ('perSeat' in row && row.perSeat === true) === perSeat) return row;
      if ('kind' in row && (row.kind === 'square' || row.kind === 'route'))
        throw new Error(`rules: ${row.kind} ${id} is one place`);
      if (perSeat && 'option' in row && row.option !== undefined)
        throw new Error(`rules: counter ${id} gives an option`);
      const { perSeat: _, seatNodes: __, ...one } = row as typeof row & { seatNodes?: unknown };
      return (perSeat ? { ...row, perSeat: true as const } : one) as typeof row;
    });
    if (changed.some((row, at) => row !== rows[at])) next = { ...next, [list]: changed };
  }
  return ruleEdit(script, next, ruleStep(perSeat ? 'perSeat' : 'oneForAll'));
}

/** The place of `seat` among the places `id` each seat has one of, on `node`, or on the place's own
 *  node again for null. Throws for a place that is one place. */
export function setSeatNode(
  script: ScriptDocument,
  id: PointId | AreaId,
  seat: Seat,
  node: Node | null,
): ScriptEdit {
  const places = rewritten(script.places, (place) => {
    if (place.kind === 'square' || place.id !== id) return place;
    if (place.perSeat !== true) throw new Error(`rules: place ${id} is one place`);
    const held = place.seatNodes ?? [];
    const own = held.find((each) => each.seat === seat);
    if (node === null ? own === undefined : own?.hx === node.hx && own.hy === node.hy) return place;
    const others = held.filter((each) => each.seat !== seat);
    const nodes = node === null ? others : [...others, { seat, hx: node.hx, hy: node.hy }];
    const { seatNodes: _, ...rest } = place;
    return nodes.length === 0 ? rest : { ...rest, seatNodes: nodes.sort((a, b) => a.seat - b.seat) };
  });
  return ruleEdit(
    script,
    places === script.places ? script : { ...script, places },
    ruleStep(node === null ? 'seatNodeCleared' : 'seatNode'),
  );
}
