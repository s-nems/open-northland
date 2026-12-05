import type { Seat } from '@open-northland/data';
import type { GroupId, Place, Rule, RuleId, ScriptDocument, TextId } from '@open-northland/map-format';
import { isDivider } from '../script/divider.js';
import { planSwitchers, type ScriptIndex } from '../script/used-by.js';
import { type FlowEntry, placeRules } from './columns.js';
import { FLOW_LINK_KINDS, type FlowLinkKind, type LineLink, readLinks, type TributeEnd } from './links.js';

/** Editor design value: past this many links of one kind into or out of one rule, those links draw as
 *  one count on the rule; past this many pairs of rules that open and wait for one tribute, it draws as
 *  a mark on each of them. */
export const HUB_LINKS = 8;

export interface FlowLink extends LineLink {
  /** Its target sits in the same column as its source or an earlier one. */
  readonly back: boolean;
  /** One of more than `HUB_LINKS` links of its kind leaving `from`, counted on `from`'s card. */
  readonly bundledAtFrom: boolean;
  /** One of more than `HUB_LINKS` links of its kind reaching `to`, counted on `to`'s card. */
  readonly bundledAtTo: boolean;
}

/** The count of a rule's bundled links of one kind and direction. */
export interface FlowHub {
  readonly kind: FlowLinkKind;
  readonly direction: 'out' | 'in';
  readonly count: number;
}

/** What a rule's card prints. */
export interface FlowCard {
  readonly rule: RuleId;
  /** An index of `steps`, or `steps.length` for the never-switched-on column. */
  readonly column: number;
  readonly entry: FlowEntry;
  readonly switchesItselfOn: boolean;
  readonly switchesItselfOff: boolean;
  /** The seats whose computer plan has a task that switches it on, in seat order. */
  readonly planSwitchers: readonly Seat[];
  readonly hubs: readonly FlowHub[];
  /** The tributes past `HUB_LINKS` pairs this rule opens or waits for, which link no rules. */
  readonly tributes: readonly TributeEnd[];
  readonly seats: readonly Seat[];
  readonly places: readonly Place['id'][];
  readonly groups: readonly GroupId[];
  readonly visible: boolean;
  readonly objective: TextId | undefined;
  readonly repeat: boolean;
  readonly skip: boolean;
}

/** A script's rules in step columns with the links among them. A divider between rules is no step: it
 *  has no card, and no line links it. */
export interface RuleFlow {
  /** Each column's rules in run order. */
  readonly steps: readonly (readonly RuleId[])[];
  /** The rules that never come into play, in run order. */
  readonly never: readonly RuleId[];
  readonly links: readonly FlowLink[];
  readonly cards: ReadonlyMap<RuleId, FlowCard>;
}

const flows = new WeakMap<ScriptDocument, RuleFlow>();

/** The flow of the script `index` reads now; built once per script object. */
export function ruleFlow(index: ScriptIndex): RuleFlow {
  const script = index.script();
  const known = flows.get(script);
  if (known !== undefined) return known;
  const flow = buildFlow(script, index);
  flows.set(script, flow);
  return flow;
}

function buildFlow(script: ScriptDocument, index: ScriptIndex): RuleFlow {
  const rules = script.folders.flatMap((folder) => folder.rules).filter((rule) => !isDivider(index, rule));
  const read = readLinks(script, index, rules, HUB_LINKS);
  const switchers = new Map(rules.map((rule) => [rule.id, planSwitchers(index, rule.id)]));
  const byPlan = new Set(
    rules.flatMap((rule) => ((switchers.get(rule.id)?.length ?? 0) > 0 ? [rule.id] : [])),
  );
  const placements = placeRules(rules, read.switchesOn, read.asks, byPlan);
  const outs: LinkCounts = new Map();
  const ins: LinkCounts = new Map();
  for (const link of read.links) {
    count(outs, link.from, link.kind);
    count(ins, link.to, link.kind);
  }
  const links = read.links.map(
    (link): FlowLink => ({
      ...link,
      back: placements.of(link.to).column <= placements.of(link.from).column,
      bundledAtFrom: countOf(outs, link.from, link.kind) > HUB_LINKS,
      bundledAtTo: countOf(ins, link.to, link.kind) > HUB_LINKS,
    }),
  );

  const places = new Map(script.places.map((place) => [place.id, place.id]));
  const groups = new Map(script.groups.map((group) => [group.id, group.id]));
  const steps = Array.from({ length: placements.steps }, (): RuleId[] => []);
  const never: RuleId[] = [];
  const cards = new Map<RuleId, FlowCard>();
  for (const rule of rules) {
    const placement = placements.of(rule.id);
    (steps[placement.column] ?? never).push(rule.id);
    const hubs: FlowHub[] = [];
    for (const kind of FLOW_LINK_KINDS) {
      const out = countOf(outs, rule.id, kind);
      const into = countOf(ins, rule.id, kind);
      if (out > HUB_LINKS) hubs.push({ kind, direction: 'out', count: out });
      if (into > HUB_LINKS) hubs.push({ kind, direction: 'in', count: into });
    }
    cards.set(rule.id, {
      rule: rule.id,
      ...placement,
      switchesItselfOn: read.switchesItselfOn.has(rule.id),
      switchesItselfOff: read.switchesItselfOff.has(rule.id),
      planSwitchers: switchers.get(rule.id) ?? [],
      hubs,
      tributes: read.tributeEnds.get(rule.id) ?? [],
      ...named(index, rule, places, groups),
      visible: rule.visible === true,
      objective: rule.objective,
      repeat: rule.repeat === true,
      skip: rule.skip === true,
    });
  }
  return { steps, never, links, cards };
}

/** Per rule, its links of each kind in `FLOW_LINK_KINDS` order. */
type LinkCounts = Map<RuleId, number[]>;

function count(counts: LinkCounts, id: RuleId, kind: FlowLinkKind): void {
  const perKind = counts.get(id) ?? FLOW_LINK_KINDS.map(() => 0);
  counts.set(id, perKind);
  const at = FLOW_LINK_KINDS.indexOf(kind);
  perKind[at] = (perKind[at] ?? 0) + 1;
}

function countOf(counts: LinkCounts, id: RuleId, kind: FlowLinkKind): number {
  return counts.get(id)?.[FLOW_LINK_KINDS.indexOf(kind)] ?? 0;
}

/** The seats, places and groups `rule` names, each once in the order of its lines. */
function named(
  index: ScriptIndex,
  rule: Rule,
  places: ReadonlyMap<string, Place['id']>,
  groups: ReadonlyMap<string, GroupId>,
): Pick<FlowCard, 'seats' | 'places' | 'groups'> {
  const seats: Seat[] = [];
  const placesNamed: Place['id'][] = [];
  const groupsNamed: GroupId[] = [];
  for (const referent of index.namedBy(rule.id)) {
    if (typeof referent === 'number') {
      seats.push(referent);
      continue;
    }
    const place = places.get(referent);
    if (place !== undefined) placesNamed.push(place);
    const group = groups.get(referent);
    if (group !== undefined) groupsNamed.push(group);
  }
  return { seats, places: placesNamed, groups: groupsNamed };
}
