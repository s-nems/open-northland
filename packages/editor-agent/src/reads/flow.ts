import type { SubMapId } from '@open-northland/data';
import { type MapContent, scopeOf } from '@open-northland/editor/model';
import { dividerTitle } from '@open-northland/editor/rules';
import type { ActionLine, ConditionLine, Rule } from '@open-northland/map-format';
import type { ListRow } from '../budget/index.js';
import { foldedRepeat, type RuleReading } from '../script/index.js';
import { MAIN_SCOPE, qualifiedId } from '../session/index.js';
import type { Held } from './rule-filters.js';

/** The deepest a chain indents; deeper rules keep this indent, their edges naming the rule before. */
const MAX_INDENT_LEVELS = 8;
/** How many rules a sub-map runs on entry an edge into it names; the rest are counted. */
const MAX_ENTRY_RULES = 5;
const INDENT = '  ';
/** What a flow prints for a field the author left empty. */
const EMPTY = '(empty)';

/** The rule or tribute a condition waits for, which its trigger names. */
function waitsOn(line: ConditionLine): string | null {
  switch (line.kind) {
    case 'ruleHolds':
    case 'ruleActive':
    case 'ruleLastHeld':
      return line.rule;
    case 'tributePaid':
      return line.tribute;
    default:
      return null;
  }
}

const REQUIRE_WORDS: { readonly [R in Rule['require']]: string } = {
  all: 'when ',
  any: 'when any of ',
  half: 'when half of ',
  none: 'when none of ',
};
/** The condition that never holds, which keeps a rule that needs all of its conditions from firing. */
const NEVER = 'never';

interface ScopedRule {
  readonly scope: SubMapId | null;
  readonly rule: Rule;
}

const rulesOf = (model: MapContent, scope: SubMapId | null): readonly Rule[] =>
  scopeOf(model, scope).script.folders.flatMap((folder) => folder.rules);

function everyRule(model: MapContent): readonly ScopedRule[] {
  const scopes: (SubMapId | null)[] = [null, ...model.meta.subMaps.map(({ id }) => id)];
  return scopes.flatMap((scope) => rulesOf(model, scope).map((rule) => ({ scope, rule })));
}

const campaignText = ({
  campaign,
  mission,
}: {
  readonly campaign: number;
  readonly mission: number;
}): string => `campaign ${campaign} mission ${mission}`;

/** `"label"` with a leading space, or nothing. */
const labelText = (rule: Rule | undefined): string =>
  rule?.label === undefined ? '' : ` ${JSON.stringify(rule.label)}`;

/** What a scope's rules say about each other: who switches whom on, shows whom, watches whom, pays which
 *  tribute. */
interface Links {
  readonly byId: ReadonlyMap<string, Rule>;
  readonly switchedOnBy: ReadonlyMap<string, readonly string[]>;
  readonly shown: ReadonlySet<string>;
  readonly watchedBy: ReadonlyMap<string, readonly string[]>;
  readonly paidIn: ReadonlyMap<string, readonly string[]>;
}

function push(map: Map<string, string[]>, key: string, value: string): void {
  const list = map.get(key) ?? [];
  if (!list.includes(value)) list.push(value);
  map.set(key, list);
}

function linksOf(rules: readonly Rule[]): Links {
  const switchedOnBy = new Map<string, string[]>();
  const watchedBy = new Map<string, string[]>();
  const paidIn = new Map<string, string[]>();
  const shown = new Set<string>();
  for (const rule of rules) {
    for (const line of rule.actions) {
      if (line.kind === 'switchOnRule' && line.rule !== null) push(switchedOnBy, line.rule, rule.id);
      if (line.kind === 'setRuleVisible' && line.visible && line.rule !== null) shown.add(line.rule);
    }
    for (const line of rule.conditions) {
      const waits = waitsOn(line);
      if (waits === null) continue;
      push(line.kind === 'tributePaid' ? paidIn : watchedBy, waits, rule.id);
    }
  }
  return { byId: new Map(rules.map((rule) => [rule.id, rule])), switchedOnBy, shown, watchedBy, paidIn };
}

/** What one flow answer is drawn from. */
export interface FlowSource {
  readonly model: MapContent;
  readonly scope: SubMapId | null;
  readonly reading: RuleReading;
  /** Every rule of the scope in run order. */
  readonly all: readonly Held[];
  /** The rules the filters keep: the only ones a chain expands. */
  readonly kept: readonly Held[];
  /** The rules `ids` names, which then are the only roots; null for every entry point. */
  readonly roots: readonly Held[] | null;
}

export interface Flow {
  /** Lines above the rows: how to read them and how the scope is entered. */
  readonly before: readonly string[];
  readonly rows: readonly ListRow[];
}

/** How to read a flow answer, said above the first page of a session's first flow. */
const FLOW_LEGEND =
  'Each line: rule [state] trigger: its other actions -> what it chains (on: switches on, off: switches off, shows/hides: an objective). A rule indented under another is one it switches on.';

class FlowWriter {
  private readonly printed = new Set<string>();
  private readonly links: Links;
  private readonly kept: ReadonlySet<string>;

  constructor(private readonly source: FlowSource) {
    this.links = linksOf(source.all.map(({ rule }) => rule));
    this.kept = new Set(source.kept.map(({ rule }) => rule.id));
  }

  private readonly id = (id: string | null): string =>
    id === null ? EMPTY : this.source.reading.qualified(id);

  private ruleRef(id: string | null, mark = ''): string {
    if (id === null) return EMPTY;
    return `${this.id(id)}${labelText(this.links.byId.get(id))}${mark}`;
  }

  private stateText(rule: Rule): string {
    const state = [rule.active === true ? 'on' : 'off'];
    if (rule.objective !== undefined) {
      state.push(rule.visible === true ? 'visible' : 'hidden');
      const words = this.source.reading.context.names.text(rule.objective);
      state.push(
        `objective ${this.id(rule.objective)}${words === undefined ? '' : ` ${JSON.stringify(words)}`}`,
      );
    }
    if (rule.skip === true) state.push('skip');
    const { repeat } = foldedRepeat(rule);
    if (repeat === true) state.push('repeat');
    else if (repeat !== false)
      state.push('every' in repeat ? `repeat ${repeat.every}s` : `repeat, pause ${repeat.pause}s`);
    return `[${state.join(', ')}]`;
  }

  private triggerText(rule: Rule): string {
    const conditions = foldedRepeat(rule).conditions.filter((line) => line.kind !== 'always');
    if (conditions.length === 0 && rule.require !== 'none')
      return rule.active === true ? 'at start' : 'once switched on';
    const blocked = rule.require === 'all' && conditions.some((line) => line.kind === NEVER);
    const judged = blocked ? conditions.filter((line) => line.kind !== NEVER) : conditions;
    if (blocked && judged.length === 0) return 'never fires';
    const counts = new Map<string, number>();
    for (const line of judged) {
      const waits = waitsOn(line);
      const key = waits === null ? line.kind : `${line.kind} ${this.id(waits)}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    const kinds = [...counts].map(([key, count]) => (count === 1 ? key : `${key} ×${count}`));
    return `${blocked ? 'never fires, though judging ' : REQUIRE_WORDS[rule.require]}${kinds.join(', ')}`;
  }

  /** Whether `rule` is a divider between rules, off by design, as the editor draws it. */
  private isDivider(rule: Rule): boolean {
    return dividerTitle(rule, this.source.reading.index.situation(rule.id)) !== undefined;
  }

  private entryRules(scope: SubMapId): string {
    const entry = rulesOf(this.source.model, scope).filter((rule) => rule.active === true);
    if (entry.length === 0) return 'runs no rule';
    const named = entry
      .slice(0, MAX_ENTRY_RULES)
      .map((rule) => qualifiedId(this.source.model, scope, rule.id));
    const rest = entry.length - named.length;
    return `runs ${named.join(', ')}${rest > 0 ? ` and ${rest} more` : ''}`;
  }

  private edgeText(line: ActionLine, path: ReadonlySet<string>): string | null {
    switch (line.kind) {
      case 'switchOnRule':
        return `on ${this.targetText(line.rule, path)}`;
      case 'switchOffRule':
        return `off ${this.ruleRef(line.rule)}`;
      case 'switchOffAllRules':
        return 'all rules off';
      case 'setRuleVisible':
        return `${line.visible ? 'shows' : 'hides'} ${this.ruleRef(line.rule)}`;
      case 'setSignal':
        return line.raised
          ? `signal ${this.id(line.signal)} to seat ${line.seat}'s plan`
          : `lowers signal ${this.id(line.signal)} of seat ${line.seat}`;
      case 'openTribute': {
        const paid = line.tribute === null ? [] : (this.links.paidIn.get(line.tribute) ?? []);
        const by =
          paid.length === 0 ? 'no rule waits for its payment' : `paid: ${paid.map(this.id).join(', ')}`;
        return `opens tribute ${this.id(line.tribute)} (${by})`;
      }
      case 'showPage': {
        const label = line.page === null ? undefined : this.source.reading.context.names.page(line.page);
        return `page ${this.id(line.page)}${label === undefined ? '' : ` ${JSON.stringify(label)}`}`;
      }
      case 'travelToMap':
        if (line.map === null) return `enters ${EMPTY}`;
        if (typeof line.map === 'string') return `enters ${line.map} (${this.entryRules(line.map)})`;
        return `enters ${campaignText(line.map)}`;
      case 'returnToMainMap':
        return `returns to ${MAIN_SCOPE}`;
      case 'winMatch':
        return `wins seat ${line.seat}`;
      case 'loseMatch':
        return `loses seat ${line.seat}`;
      case 'endMap':
        return 'ends the map';
      case 'endMapWithFilm':
        return `ends the map with film ${line.film}`;
      case 'unlockMap':
        return `unlocks ${line.map === null ? EMPTY : campaignText(line.map)}`;
      default:
        return null;
    }
  }

  /** A rule a line switches on: bare where the chain prints it next, else marked why it is not. */
  private targetText(id: string | null, path: ReadonlySet<string>): string {
    if (id === null) return EMPTY;
    if (!this.links.byId.has(id)) return `${this.id(id)} (no such rule)`;
    if (path.has(id)) return this.ruleRef(id, ' (loop back)');
    if (!this.kept.has(id)) return this.ruleRef(id, ' (outside the filter)');
    if (this.printed.has(id)) return this.ruleRef(id, ' (above)');
    return this.id(id);
  }

  private nodeLine(rule: Rule, path: ReadonlySet<string>, note: string): string {
    const plain = new Map<string, number>();
    const edges: string[] = [];
    for (const line of rule.actions) {
      const edge = this.edgeText(line, path);
      if (edge !== null) edges.push(edge);
      else plain.set(line.kind, (plain.get(line.kind) ?? 0) + 1);
    }
    const watchers = this.links.watchedBy.get(rule.id) ?? [];
    if (watchers.length > 0) edges.push(`watched by ${watchers.map(this.id).join(', ')}`);
    const does = [...plain].map(([kind, count]) => (count === 1 ? kind : `${kind} ×${count}`)).join(', ');
    const head = `${this.id(rule.id)}${labelText(rule)} ${this.stateText(rule)} ${this.triggerText(rule)}`;
    const acts = rule.actions.length === 0 ? ': nothing' : does === '' ? '' : `: ${does}`;
    return `${head}${acts}${edges.length === 0 ? '' : ` -> ${edges.join(', ')}`}${note}`;
  }

  /** `rule`'s line and, under it, the chains of the rules it switches on that print here first. */
  private chain(rule: Rule, depth: number, path: Set<string>, note = ''): string[] {
    const indent = INDENT.repeat(Math.min(depth, MAX_INDENT_LEVELS));
    const line = `${indent}${this.nodeLine(rule, path, note)}`;
    this.printed.add(rule.id);
    path.add(rule.id);
    const lines = [line];
    for (const action of rule.actions) {
      if (action.kind !== 'switchOnRule') continue;
      const next = action.rule === null ? undefined : this.links.byId.get(action.rule);
      if (next === undefined || path.has(next.id) || this.printed.has(next.id) || !this.kept.has(next.id))
        continue;
      lines.push(...this.chain(next, depth + 1, path));
    }
    path.delete(rule.id);
    return lines;
  }

  private row(rule: Rule, heading: string, note = ''): ListRow {
    return { heading, text: this.chain(rule, 0, new Set(), note).join('\n') };
  }

  rows(): readonly ListRow[] {
    const { kept, roots } = this.source;
    const rows: ListRow[] = [];
    if (roots !== null) {
      for (const { rule } of roots)
        if (!this.printed.has(rule.id)) rows.push(this.row(rule, 'From the rules asked:'));
      return rows;
    }
    const starting = kept.filter(({ rule }) => rule.active === true);
    const immediate = starting.filter(({ rule }) => this.triggerText(rule) === 'at start');
    for (const { rule } of [...immediate, ...starting.filter((each) => !immediate.includes(each))])
      if (!this.printed.has(rule.id)) rows.push(this.row(rule, 'On at the start (entry points):'));
    for (const { rule } of kept) {
      const by = this.links.switchedOnBy.get(rule.id) ?? [];
      if (this.printed.has(rule.id) || by.length === 0) continue;
      const note = ` (switched on by ${by.map(this.id).join(', ')})`;
      rows.push(this.row(rule, 'Switched on only by rules not on the chains above:', note));
    }
    const never = kept.filter(({ rule }) => !this.printed.has(rule.id));
    const dead = never.filter(({ rule }) => !this.isDivider(rule));
    const dividers = never.length - dead.length;
    if (never.length > 0)
      rows.push({
        heading: 'Dead ends: off at the start and no rule switches them on, so they never fire:',
        text: [
          ...dead.map(({ rule }) => this.ruleRef(rule.id)),
          ...(dividers === 0
            ? []
            : [`${dead.length === 0 ? '' : 'and '}${dividers} ${dividers === 1 ? 'divider' : 'dividers'}`]),
        ].join(', '),
      });
    const unseen = kept.filter(
      ({ rule }) => rule.objective !== undefined && rule.visible !== true && !this.links.shown.has(rule.id),
    );
    if (unseen.length > 0)
      rows.push({
        heading: 'Objectives never shown: hidden at the start and no setRuleVisible shows them:',
        text: unseen.map(({ rule }) => this.ruleRef(rule.id)).join(', '),
      });
    return rows;
  }
}

/** How the scope is entered, for a sub-map: the rules of other scopes that travel to it. */
function entryLine(source: FlowSource): string | null {
  const { model, scope } = source;
  if (scope === null) return null;
  const travels = everyRule(model).filter(({ rule }) =>
    rule.actions.some((line) => line.kind === 'travelToMap' && line.map === scope),
  );
  const by =
    travels.length === 0
      ? 'no rule travels to it'
      : `entered by ${travels.map(({ scope: from, rule }) => `${qualifiedId(model, from, rule.id)}${labelText(rule)}`).join(', ')}`;
  return `Sub-map ${scope}: ${by}; its rules on at the start run on entry, and returnToMainMap goes back to ${MAIN_SCOPE}.`;
}

/**
 * `read_script` detail "flow": a scope's rules as chains, from the rules on at the start (or the rules
 * `ids` names) along the rules each switches on, every rule printed once; then the rules switched on
 * only from elsewhere, the rules nothing switches on and the objectives nothing shows.
 */
export function ruleFlow(source: FlowSource, firstPage: boolean, legend: boolean): Flow {
  const entry = entryLine(source);
  const head = [...(legend ? [FLOW_LEGEND] : []), ...(entry === null ? [] : [entry])];
  const before = firstPage ? head : [];
  return { before, rows: new FlowWriter(source).rows() };
}
