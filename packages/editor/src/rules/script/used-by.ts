import type { Seat } from '@open-northland/data';
import {
  computerReferences,
  type GroupId,
  isPointOrArea,
  type Place,
  type Rule,
  type RuleId,
  type ScriptDocument,
  storedIn,
} from '@open-northland/map-format';
import type { ActionKind, ConditionKind } from '../catalogue.js';
import { dividerTitle } from './divider.js';
import { ownGroups } from './people.js';
import { forEachTypedLine, type Referent, referentsIn } from './references.js';
import { computerUsers } from './thing-lines.js';

/** Where a script names a referent: a field of a rule's line, a rule's goal text, a place that follows
 *  a group, or a field of a
 *  computer seat's program that names a place, group, signal, counter or rule. `skipped` marks a use in a rule „Pomiń w grze”, which the game
 *  plays as an empty rule. */
export type Use =
  | {
      readonly where: 'line';
      readonly rule: RuleId;
      readonly skipped: boolean;
      readonly list: 'conditions' | 'actions';
      readonly index: number;
      readonly kind: ConditionKind | ActionKind;
      readonly field: string;
    }
  | { readonly where: 'objective'; readonly rule: RuleId; readonly skipped: boolean }
  | { readonly where: 'place'; readonly place: Place['id'] }
  | { readonly where: 'computer'; readonly seat: Seat; readonly path: readonly (string | number)[] };

/** What the sentence of a rule needs to know about the rest of the script. */
export interface RuleSituation {
  /** An action of a rule the game plays, this one's own included, switches this one on: it can be
   *  on again after it fires or after the start, and each switch restarts its clock. */
  readonly switchedOnAgain: boolean;
  /** A line of the script names this rule: switches it, asks after it or reads it. */
  readonly named: boolean;
  /** The groups whose equip lines read as the equipment of the line that gives them people
   *  (`ownGroups`); without them none does. */
  readonly ownGroups?: ReadonlySet<GroupId>;
}

/** A rule and its run index: its place in run order from 0, the index the game's program gives it.
 *  The number shown to the author counts from 1: `run + 1`. */
interface IndexedRule {
  readonly rule: Rule;
  readonly run: number;
}

/** What names what in one script. Each answer reads the script as it stands at the question. */
export interface ScriptIndex {
  /** The script the answers read now: its scope's. */
  script(): ScriptDocument;
  rule(id: RuleId): IndexedRule | undefined;
  /** Every use of `referent`: in rules in run order, each rule's lines in order and its goal text
   *  last, then in computer seats in seat order. */
  usesOf(referent: Referent): readonly Use[];
  /** What rule `id` names, each once, in the order of its lines, its goal text last. */
  namedBy(id: RuleId): readonly Referent[];
  situation(id: RuleId): RuleSituation;
}

/** The actions that switch a rule on: by name, or drawn among others. */
const SWITCH_ON: ReadonlySet<ConditionKind | ActionKind> = new Set<ActionKind>([
  'switchOnRule',
  'switchOnRandomRules',
]);
/** The action that runs a rule's actions without switching it on. */
const RUNS: ReadonlySet<ConditionKind | ActionKind> = new Set<ActionKind>(['runRuleActions']);
/** The field of a computer plan's task that switches a rule on. */
const PLAN_SWITCH_ON = 'rule';
/** Whether `use` switches its rule on: an action the game plays, or a computer plan's task. */
const switchesOn = (use: Use): boolean =>
  use.where === 'computer'
    ? use.path.at(-1) === PLAN_SWITCH_ON
    : use.where === 'line' && SWITCH_ON.has(use.kind) && !use.skipped;

/** The condition that judges another rule's conditions whether that rule is on or not. */
export const ASK: ConditionKind = 'ruleHolds';
const ASKS: ReadonlySet<ConditionKind> = new Set([ASK]);
/** The holder of every use in the computer seats. */
const COMPUTER = Symbol('computer seats');
/** The holder of every use in the places. */
const PLACES = Symbol('places');
type Holder = RuleId | typeof COMPUTER | typeof PLACES;
type Held = readonly (readonly [Referent, Use])[];

/**
 * The index of the script of `scope` (the main map or a sub-map). It catches up at each question with
 * the script the scope then holds: an edit replaces the objects it changes and shares the rest, so
 * only rules whose object is new are read again, and the computer seats only when their list is new.
 */
export function scriptIndex(scope: { readonly script: ScriptDocument }): ScriptIndex {
  let indexed: ScriptDocument | undefined;
  let folders: ScriptDocument['folders'] | undefined;
  let places: ScriptDocument['places'] | undefined;
  let placeUses: Held = [];
  let computer: ScriptDocument['computer'] | undefined;
  const rules = new Map<RuleId, { readonly rule: Rule; readonly uses: Held }>();
  let order: readonly RuleId[] = [];
  const runs = new Map<RuleId, number>();
  let computerUses: Held = [];
  /** Per referent, the uses of each holder that names it. */
  const users = new Map<Referent, Map<Holder, Use[]>>();

  const link = (holder: Holder, held: Held): void => {
    for (const [referent, use] of held) {
      const holders = users.get(referent) ?? new Map<Holder, Use[]>();
      users.set(referent, holders);
      const uses = holders.get(holder);
      if (uses === undefined) holders.set(holder, [use]);
      else uses.push(use);
    }
  };
  const unlink = (holder: Holder, held: Held): void => {
    for (const [referent] of held) {
      const holders = users.get(referent);
      holders?.delete(holder);
      if (holders?.size === 0) users.delete(referent);
    }
  };

  const catchUpRules = (next: ScriptDocument['folders']): void => {
    let at = 0;
    let reordered = false;
    for (const folder of next) {
      for (const rule of folder.rules) {
        if (order[at] !== rule.id) reordered = true;
        at += 1;
        const entry = rules.get(rule.id);
        if (entry?.rule === rule) continue;
        if (entry !== undefined) unlink(rule.id, entry.uses);
        const uses = ruleUses(rule);
        link(rule.id, uses);
        rules.set(rule.id, { rule, uses });
      }
    }
    if (!reordered && at === order.length) return;
    order = next.flatMap((folder) => folder.rules.map((rule) => rule.id));
    runs.clear();
    for (const [run, id] of order.entries()) runs.set(id, run);
    for (const [id, entry] of rules) {
      if (runs.has(id)) continue;
      unlink(id, entry.uses);
      rules.delete(id);
    }
  };

  const catchUp = (): void => {
    const next = scope.script;
    if (next === indexed) return;
    indexed = next;
    if (next.folders !== folders) {
      folders = next.folders;
      catchUpRules(next.folders);
    }
    if (next.places !== places) {
      places = next.places;
      unlink(PLACES, placeUses);
      placeUses = next.places.flatMap(placeUse);
      link(PLACES, placeUses);
    }
    if (next.computer !== computer) {
      computer = next.computer;
      unlink(COMPUTER, computerUses);
      computerUses = next.computer.flatMap(computerSeatUses);
      link(COMPUTER, computerUses);
    }
  };

  const runOf = (holder: Holder): number => {
    // The places come after every rule, the computer seats last.
    if (holder === PLACES) return Number.MAX_SAFE_INTEGER;
    return holder === COMPUTER ? Number.POSITIVE_INFINITY : (runs.get(holder) ?? Number.POSITIVE_INFINITY);
  };

  return {
    script: () => scope.script,
    rule(id) {
      catchUp();
      const entry = rules.get(id);
      const run = runs.get(id);
      return entry === undefined || run === undefined ? undefined : { rule: entry.rule, run };
    },
    usesOf(referent) {
      catchUp();
      const holders = users.get(referent);
      if (holders === undefined) return [];
      return [...holders].sort(([a], [b]) => runOf(a) - runOf(b)).flatMap(([, uses]) => uses);
    },
    namedBy(id) {
      catchUp();
      return [...new Set(rules.get(id)?.uses.map(([referent]) => referent))];
    },
    situation(id) {
      catchUp();
      const uses = [...(users.get(id)?.values() ?? [])].flat();
      return {
        switchedOnAgain: uses.some(switchesOn),
        named: uses.some((use) => use.where === 'line'),
        ownGroups: ownGroups(scope.script),
      };
    },
  };
}

/** The seats whose computer plan has a task that switches rule `id` on, each once, in seat order: a
 *  plan names a rule only in such a task. */
export function planSwitchers(index: ScriptIndex, id: RuleId): readonly Seat[] {
  return computerUsers(index, id);
}

/**
 * Whether `rule` is off at the start and nothing brings it into play: no line of another rule the game
 * plays switches it on or runs its actions, so they never run. A rule without actions whose conditions
 * another rule asks after is in play: that question judges them whether the rule is on or not. A
 * divider between rules is off by design and no rule to bring into play.
 */
export function outOfPlay(index: ScriptIndex, rule: Rule): boolean {
  if (rule.active) return false;
  const uses = index.usesOf(rule.id);
  if (dividerTitle(rule, { named: uses.some((use) => use.where === 'line') }) !== undefined) return false;
  const byOthers = (kinds: ReadonlySet<ConditionKind | ActionKind>) =>
    uses.some((use) => use.where === 'line' && kinds.has(use.kind) && use.rule !== rule.id && !use.skipped);
  const byPlan = planSwitchers(index, rule.id).length > 0;
  return !byOthers(SWITCH_ON) && !byOthers(RUNS) && !byPlan && (rule.actions.length > 0 || !byOthers(ASKS));
}

/** The group `place` follows, as a use. */
const placeUse = (place: Place): Held =>
  !isPointOrArea(place) || place.follows === undefined
    ? []
    : [[place.follows, { where: 'place', place: place.id }]];

function ruleUses(rule: Rule): Held {
  const held: [Referent, Use][] = [];
  const skipped = rule.skip === true;
  forEachTypedLine(rule, ({ list, index, line, fields }) => {
    for (const field of fields) {
      for (const referent of referentsIn(field, storedIn(line, field))) {
        const use = {
          where: 'line',
          rule: rule.id,
          skipped,
          list,
          index,
          kind: line.kind,
          field: field.name,
        } as const;
        held.push([referent, use]);
      }
    }
  });
  if (rule.objective !== undefined)
    held.push([rule.objective, { where: 'objective', rule: rule.id, skipped }]);
  if (rule.objectiveCounter !== undefined)
    held.push([rule.objectiveCounter, { where: 'objective', rule: rule.id, skipped }]);
  return held;
}

function computerSeatUses(seat: ScriptDocument['computer'][number]): Held {
  return computerReferences(seat).flatMap((reference) =>
    reference.names === 'condition' || reference.value === null
      ? []
      : [[reference.value, { where: 'computer', seat: seat.seat, path: reference.path }] as const],
  );
}
