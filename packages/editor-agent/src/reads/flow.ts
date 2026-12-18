import type { Seat, SubMapId } from '@open-northland/data';
import type { MapContent } from '@open-northland/editor/model';
import { dividerTitle, planSwitchers, type ScriptIndex } from '@open-northland/editor/rules';
import type { ActionLine, ConditionLine, Rule } from '@open-northland/map-format';
import type { ListRow } from '../budget/index.js';
import {
  everyRule,
  foldedRepeat,
  type RuleReading,
  type RuleTrigger,
  rulesOf,
  ruleTrigger,
  triggerText,
} from '../script/index.js';
import { MAIN_SCOPE, qualifiedId } from '../session/index.js';
import type { Held } from './rule-filters.js';

/** The deepest a chain indents; deeper rules keep this indent, their edges naming the rule before. */
const MAX_INDENT_LEVELS = 8;
/** How many rules a sub-map runs on entry an edge into it names; the rest are counted. */
const MAX_ENTRY_RULES = 5;
/** The most characters one row of a list of rules takes; the list goes on in the next row, so a page
 *  ends between two rules. An agent design value. */
const MAX_LIST_ROW_CHARS = 2000;
const INDENT = '  ';
const LIST_JOINER = ', ';
/** What a flow prints for a field the author left empty. */
const EMPTY = '(empty)';
/** How a flow words a rule that fires at once. */
const OPENINGS = { atStart: 'at start', onSwitch: 'once switched on' } as const;
/** The trigger of a rule the game plays as nothing. */
const SKIPPED = 'never fires (skip)';
/** The condition that judges another rule's conditions whether that rule is on or not. */
const ASKS = 'ruleHolds';

const ASKED = 'From the rules asked:';
const ENTRY = 'On at the start (entry points):';
const PLANNED = "Switched on by a seat's computer plan:";
const ELSEWHERE = 'Switched on or run only by rules not on the chains above:';
const DEAD_ENDS = 'Dead ends: off at the start and no rule switches them on, so they never fire:';
const NEVER_REACHED =
  'Switched on or run only by themselves or by rules that never fire, so their actions never run:';
const QUESTIONS = 'Never fire, without actions; other rules ask whether their conditions hold:';
const UNSEEN = 'Objectives never shown: hidden at the start and no setRuleVisible shows them:';

/** The rule, tribute, button or question a condition waits for, which its trigger names. */
function waitsOn(line: ConditionLine): string | null {
  switch (line.kind) {
    case 'ruleHolds':
    case 'ruleActive':
    case 'ruleLastHeld':
      return line.rule;
    case 'tributePaid':
      return line.tribute;
    case 'buttonPressed':
      return line.button;
    case 'questionAnswered':
      return line.question;
    default:
      return null;
  }
}

/** The rules a line switches on: its one rule, or every rule a random switch-on draws among. */
function switchedOn(line: ActionLine): readonly string[] {
  if (line.kind === 'switchOnRule') return line.rule === null ? [] : [line.rule];
  if (line.kind === 'switchOnRandomRules') return line.rules ?? [];
  return [];
}

/** The rule whose actions a line runs, or none. */
function runs(line: ActionLine): readonly string[] {
  return line.kind === 'runRuleActions' && line.rule !== null ? [line.rule] : [];
}

/** The rules a line leads on to: those it switches on and the one whose actions it runs. */
const leadsTo = (line: ActionLine): readonly string[] => [...switchedOn(line), ...runs(line)];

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
 *  tribute, waits for a press of which button or an answer to which question; and the seats whose plan
 *  switches a rule on. */
interface Links {
  readonly byId: ReadonlyMap<string, Rule>;
  readonly switchedOnBy: ReadonlyMap<string, readonly string[]>;
  /** Per rule, the rules whose lines run its actions. */
  readonly runBy: ReadonlyMap<string, readonly string[]>;
  readonly plannedBy: ReadonlyMap<string, readonly Seat[]>;
  readonly shown: ReadonlySet<string>;
  readonly watchedBy: ReadonlyMap<string, readonly string[]>;
  readonly paidIn: ReadonlyMap<string, readonly string[]>;
  readonly pressedIn: ReadonlyMap<string, readonly string[]>;
  readonly answeredIn: ReadonlyMap<string, readonly string[]>;
}

function push(map: Map<string, string[]>, key: string, value: string): void {
  const list = map.get(key) ?? [];
  if (!list.includes(value)) list.push(value);
  map.set(key, list);
}

function linksOf(rules: readonly Rule[], index: ScriptIndex): Links {
  const switchedOnBy = new Map<string, string[]>();
  const runBy = new Map<string, string[]>();
  const plannedBy = new Map<string, readonly Seat[]>();
  const watchedBy = new Map<string, string[]>();
  const paidIn = new Map<string, string[]>();
  const pressedIn = new Map<string, string[]>();
  const answeredIn = new Map<string, string[]>();
  const shown = new Set<string>();
  for (const rule of rules) {
    const seats = planSwitchers(index, rule.id);
    if (seats.length > 0) plannedBy.set(rule.id, seats);
    for (const line of rule.actions) {
      for (const next of switchedOn(line)) push(switchedOnBy, next, rule.id);
      // A skipped rule runs nothing.
      if (rule.skip !== true) for (const next of runs(line)) push(runBy, next, rule.id);
      if (line.kind === 'setRuleVisible' && line.visible && line.rule !== null) shown.add(line.rule);
    }
    for (const line of rule.conditions) {
      const waits = waitsOn(line);
      if (waits === null) continue;
      push(waitedIn(line, { paidIn, pressedIn, answeredIn, watchedBy }), waits, rule.id);
    }
  }
  const byId = new Map(rules.map((rule) => [rule.id, rule]));
  return { byId, switchedOnBy, runBy, plannedBy, shown, watchedBy, paidIn, pressedIn, answeredIn };
}

/** The links `line` waits in: a payment, a press, an answer, else a rule it watches. */
function waitedIn(
  line: ConditionLine,
  links: Record<'paidIn' | 'pressedIn' | 'answeredIn' | 'watchedBy', Map<string, string[]>>,
): Map<string, string[]> {
  switch (line.kind) {
    case 'tributePaid':
      return links.paidIn;
    case 'buttonPressed':
      return links.pressedIn;
    case 'questionAnswered':
      return links.answeredIn;
    default:
      return links.watchedBy;
  }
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
  "Each line: rule [state] trigger: its other actions -> what it chains (on: switches on, runs actions of: runs that rule's actions in place, off: switches off, shows/hides: an objective). A rule indented under another is one it switches on or whose actions it runs.";

/** `rows` of `heading` holding `items` joined, each row at most {@link MAX_LIST_ROW_CHARS} but for an
 *  item longer alone. */
function listRows(heading: string, items: readonly string[]): ListRow[] {
  const rows: ListRow[] = [];
  let row = '';
  for (const item of items) {
    if (row !== '' && row.length + LIST_JOINER.length + item.length > MAX_LIST_ROW_CHARS) {
      rows.push({ heading, text: row });
      row = '';
    }
    row = row === '' ? item : `${row}${LIST_JOINER}${item}`;
  }
  if (row !== '') rows.push({ heading, text: row });
  return rows;
}

class FlowWriter {
  private readonly printed = new Set<string>();
  private readonly links: Links;
  private readonly kept: ReadonlySet<string>;
  private readonly triggers = new Map<string, RuleTrigger>();
  /** The rules whose actions a reached rule whose actions run runs, filled as {@link reached} is. */
  private readonly ran = new Set<string>();
  /** The rules on at the start, those a seat's plan switches on and those a rule whose actions run
   *  switches on or runs; no other rule's actions ever run. */
  private readonly reached: ReadonlySet<string>;

  constructor(private readonly source: FlowSource) {
    this.links = linksOf(
      source.all.map(({ rule }) => rule),
      source.reading.index,
    );
    this.kept = new Set(source.kept.map(({ rule }) => rule.id));
    this.reached = this.reachedRules();
  }

  private trigger(rule: Rule): RuleTrigger {
    const known = this.triggers.get(rule.id);
    if (known !== undefined) return known;
    const trigger = ruleTrigger(rule, this.source.reading.index.situation(rule.id));
    this.triggers.set(rule.id, trigger);
    return trigger;
  }

  /** Whether `rule` can fire: the game plays it and its conditions can be met. */
  private fires(rule: Rule): boolean {
    return rule.skip !== true && this.trigger(rule).kind !== 'never';
  }

  /** Whether `rule`'s actions run: it fires, or a reached rule whose actions run runs them, which judges
   *  none of its conditions. A skipped rule has no actions to run. */
  private acts(rule: Rule): boolean {
    return this.fires(rule) || (rule.skip !== true && this.ran.has(rule.id));
  }

  private reachedRules(): ReadonlySet<string> {
    const reached = new Set<string>();
    const waiting = this.source.all.flatMap(({ rule }) =>
      rule.active === true || this.links.plannedBy.has(rule.id) ? [rule] : [],
    );
    // A rule reached before a run makes its actions run is visited again then.
    const followed = new Set<string>();
    for (let rule = waiting.pop(); rule !== undefined; rule = waiting.pop()) {
      reached.add(rule.id);
      if (followed.has(rule.id) || !this.acts(rule)) continue;
      followed.add(rule.id);
      for (const line of rule.actions) {
        for (const id of runs(line)) this.ran.add(id);
        for (const id of leadsTo(line)) {
          const next = this.links.byId.get(id);
          if (next !== undefined && !followed.has(next.id)) waiting.push(next);
        }
      }
    }
    return reached;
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
    if (rule.skip === true) return SKIPPED;
    return triggerText(this.trigger(rule), OPENINGS, (lines) => this.conditionKinds(lines));
  }

  /** `groupGone ×2, ruleHolds main:r3`: the kinds of `lines`, a rule, tribute, button or question waited
   *  for by its id. */
  private conditionKinds(lines: readonly ConditionLine[]): string {
    const counts = new Map<string, number>();
    for (const line of lines) {
      const waits = waitsOn(line);
      const key = waits === null ? line.kind : `${line.kind} ${this.id(waits)}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return [...counts].map(([key, count]) => (count === 1 ? key : `${key} ×${count}`)).join(', ');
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
      case 'runRuleActions':
        return `runs actions of ${this.targetText(line.rule, path)}`;
      case 'switchOffAllRules':
        return 'all rules off';
      case 'switchOnRandomRules':
        return `on ${line.count ?? EMPTY} drawn of ${line.rules === null ? EMPTY : line.rules.map((id) => this.targetText(id, path)).join(', ')}`;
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
      case 'showButton': {
        const pressed = line.button === null ? [] : (this.links.pressedIn.get(line.button) ?? []);
        const by =
          pressed.length === 0
            ? 'no rule waits for its press'
            : `pressed: ${pressed.map(this.id).join(', ')}`;
        return `shows button ${this.id(line.button)} to seat ${line.seat ?? EMPTY} (${by})`;
      }
      case 'askQuestion': {
        const answered = line.question === null ? [] : (this.links.answeredIn.get(line.question) ?? []);
        const by =
          answered.length === 0
            ? 'no rule waits for its answer'
            : `answered: ${answered.map(this.id).join(', ')}`;
        return `puts question ${this.id(line.question)} to seat ${line.seat ?? EMPTY} (${by})`;
      }
      case 'showPage': {
        const label = line.page === null ? undefined : this.source.reading.context.names.page(line.page);
        const reader = typeof line.seat === 'number' ? ` for seat ${line.seat}` : '';
        return `page ${this.id(line.page)}${label === undefined ? '' : ` ${JSON.stringify(label)}`}${reader}`;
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

  /** `rule`'s line; one whose actions never run chains nothing, its actions read as plain kinds. */
  private nodeLine(rule: Rule, path: ReadonlySet<string>, note: string): string {
    const plain = new Map<string, number>();
    const edges: string[] = [];
    const chains = this.acts(rule);
    for (const line of rule.actions) {
      const edge = chains ? this.edgeText(line, path) : null;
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

  /** `rule`'s line and, under it, the chains of the rules it switches on that print here first; a
   *  switch of itself reads as a loop. */
  private chain(rule: Rule, depth: number, path: Set<string>, note = ''): string[] {
    const indent = INDENT.repeat(Math.min(depth, MAX_INDENT_LEVELS));
    path.add(rule.id);
    const line = `${indent}${this.nodeLine(rule, path, note)}`;
    this.printed.add(rule.id);
    const lines = [line];
    const actions = this.acts(rule) ? rule.actions : [];
    for (const id of actions.flatMap(leadsTo)) {
      const next = this.links.byId.get(id);
      if (next === undefined || path.has(next.id) || this.printed.has(next.id) || !this.kept.has(next.id))
        continue;
      lines.push(...this.chain(next, depth + 1, path));
    }
    path.delete(rule.id);
    return lines;
  }

  /** The lines of `rule`'s chain, a row each, so a page ends between two rules. */
  private chainRows(rule: Rule, heading: string, note = ''): ListRow[] {
    return this.chain(rule, 0, new Set(), note).map((text) => ({ heading, text }));
  }

  /** The rules the game plays, `rule` aside, that ask whether `rule`'s conditions hold. */
  private askedBy(rule: Rule): readonly string[] {
    const asking = this.source.reading.index
      .usesOf(rule.id)
      .flatMap((use) =>
        use.where === 'line' && use.kind === ASKS && use.rule !== rule.id && !use.skipped ? [use.rule] : [],
      );
    return [...new Set(asking)];
  }

  /** `seat 1's plan, main:r7`: what switches `rule` on, the seats' plans first. */
  private switchersText(rule: Rule): string {
    const seats = (this.links.plannedBy.get(rule.id) ?? []).map((seat) => `seat ${seat}'s plan`);
    const rules = (this.links.switchedOnBy.get(rule.id) ?? []).map((id) =>
      id === rule.id ? 'itself' : this.id(id),
    );
    return [...seats, ...rules].join(', ');
  }

  /** ` (switched on by main:r2) (actions run by main:r5)`: what brings `rule` in, each part only where
   *  something does. */
  private reachersText(rule: Rule): string {
    const by = this.switchersText(rule);
    const runners = (this.links.runBy.get(rule.id) ?? []).map(this.id).join(', ');
    return `${by === '' ? '' : ` (switched on by ${by})`}${runners === '' ? '' : ` (actions run by ${runners})`}`;
  }

  /** A rule that never fires, as the list of them names it: skipped, and switched on or run by whom. */
  private neverText(rule: Rule): string {
    return `${this.ruleRef(rule.id)}${rule.skip === true ? ' (skip)' : ''}${this.reachersText(rule)}`;
  }

  rows(): readonly ListRow[] {
    const { kept, roots } = this.source;
    const rows: ListRow[] = [];
    if (roots !== null) {
      for (const { rule } of roots) if (!this.printed.has(rule.id)) rows.push(...this.chainRows(rule, ASKED));
      return rows;
    }
    const starting = kept.filter(({ rule }) => rule.active === true);
    const immediate = starting.filter(({ rule }) => this.fires(rule) && this.trigger(rule).kind === 'atOnce');
    for (const { rule } of [...immediate, ...starting.filter((each) => !immediate.includes(each))])
      if (!this.printed.has(rule.id)) rows.push(...this.chainRows(rule, ENTRY));
    for (const { rule } of kept) {
      if (this.printed.has(rule.id) || !this.links.plannedBy.has(rule.id)) continue;
      rows.push(...this.chainRows(rule, PLANNED, ` (switched on by ${this.switchersText(rule)})`));
    }
    for (const { rule } of kept) {
      if (this.printed.has(rule.id) || !this.reached.has(rule.id)) continue;
      rows.push(...this.chainRows(rule, ELSEWHERE, this.reachersText(rule)));
    }
    // What is left no rule that fires reaches: it never fires.
    const left = kept.map(({ rule }) => rule).filter((rule) => !this.printed.has(rule.id));
    const dividers = left.filter((rule) => this.isDivider(rule)).length;
    const questions = left.filter(
      (rule) => !this.isDivider(rule) && rule.actions.length === 0 && this.askedBy(rule).length > 0,
    );
    const never = left.filter((rule) => !this.isDivider(rule) && !questions.includes(rule));
    const switched = (rule: Rule) =>
      (this.links.switchedOnBy.get(rule.id) ?? []).length > 0 ||
      (this.links.runBy.get(rule.id) ?? []).length > 0;
    const dead = never.filter((rule) => !switched(rule));
    const dividerText = `${dividers} ${dividers === 1 ? 'divider' : 'dividers'}`;
    rows.push(
      ...listRows(DEAD_ENDS, [
        ...dead.map((rule) => this.neverText(rule)),
        ...(dividers === 0 ? [] : [dead.length === 0 ? dividerText : `and ${dividerText}`]),
      ]),
    );
    rows.push(
      ...listRows(
        NEVER_REACHED,
        never.filter(switched).map((rule) => this.neverText(rule)),
      ),
    );
    rows.push(
      ...listRows(
        QUESTIONS,
        questions.map(
          (rule) => `${this.ruleRef(rule.id)} (asked by ${this.askedBy(rule).map(this.id).join(', ')})`,
        ),
      ),
    );
    const unseen = kept.filter(
      ({ rule }) => rule.objective !== undefined && rule.visible !== true && !this.links.shown.has(rule.id),
    );
    rows.push(
      ...listRows(
        UNSEEN,
        unseen.map(({ rule }) => this.ruleRef(rule.id)),
      ),
    );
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
 * `read_script` detail "flow": a scope's rules as chains, from the rules on at the start and those a
 * seat's plan switches on (or the rules `ids` names) along the rules each switches on or runs, every rule
 * printed once; then the rules switched on only from elsewhere, the rules that never fire and the
 * objectives nothing shows. Which rules fire agrees with each rule's sentence: a skipped rule and one
 * whose conditions can never be met chain nothing.
 */
export function ruleFlow(source: FlowSource, firstPage: boolean, legend: boolean): Flow {
  const entry = entryLine(source);
  const head = [...(legend ? [FLOW_LEGEND] : []), ...(entry === null ? [] : [entry])];
  const before = firstPage ? head : [];
  return { before, rows: new FlowWriter(source).rows() };
}
