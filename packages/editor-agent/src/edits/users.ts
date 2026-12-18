import { actionRows, deleteLine, ownGroups, referentsIn } from '@open-northland/editor/rules';
import type { QuestionField } from '@open-northland/editor/texts';
import {
  blockTexts,
  type ComputerSeat,
  computerReferences,
  GOAL_FIELDS,
  type LineField,
  type PageId,
  RESULT_FIELDS,
  type Rule,
  type RuleId,
  storedIn,
  type TextId,
} from '@open-northland/map-format';
import { type Batch, ruleIn } from './batch.js';
import type { Draft, Touch } from './handler.js';
import { writtenPlans } from './players/plan/state.js';
import { type JsonPath, type Problem, problem } from './problems.js';

/** What names an entity a batch deletes, once the batch is applied: as a refusal names it, and
 *  whether `"uses": "remove_lines"` takes it away (a rule's line does, nothing else). */
export interface User {
  readonly text: string;
  readonly line: boolean;
}

/** Whether `field` holds `id`: as its one referent, or as an entry of a list such as a random switch's. */
const names = (field: LineField, value: unknown, id: string): boolean =>
  referentsIn(field, value).includes(id);

/** The kinds of the lines of `rule` that name `id`, conditions first, each once. */
function namingKinds(rule: Rule, id: string): string[] {
  const kinds = [
    ...rule.conditions.filter((line) =>
      GOAL_FIELDS[line.kind].some((field) => names(field, storedIn(line, field), id)),
    ),
    ...rule.actions.filter((line) =>
      RESULT_FIELDS[line.kind].some((field) => names(field, storedIn(line, field), id)),
    ),
  ].map((line) => line.kind);
  return [...new Set(kinds)];
}

/** Whether a line of `rule` names rule, place or group `id`. */
export const namesRule = (rule: Rule, id: string): boolean => namingKinds(rule, id).length > 0;

/** How rule `rule` names `id` as the batch leaves it: its lines, its objective text and the counter
 *  that text prints; nothing for a rule the batch deletes. */
function ruleUsers(rule: RuleId, id: string, batch: Batch): User[] {
  if (batch.deleted.has(rule)) return [];
  const held = batch.written.get(rule) ?? batch.storedRule(rule)?.rule;
  if (held === undefined) return [];
  const users: User[] = [];
  const kinds = namingKinds(held, id);
  if (kinds.length > 0) users.push({ text: `${rule} (${kinds.join(', ')})`, line: true });
  if (held.objective === id) users.push({ text: `the objective of ${rule}`, line: false });
  if (held.objectiveCounter === id) users.push({ text: `the objective counter of ${rule}`, line: false });
  return users;
}

/** Whether `plan` names place, group, signal, counter or rule `id`. */
const planNames = (plan: ComputerSeat, id: string): boolean =>
  computerReferences(plan).some((reference) => reference.names !== 'condition' && reference.value === id);

/** What names place, group, signal, tribute, counter or rule `id` in the script once the batch is applied:
 *  rules in run order, then the seats' plans, as the batch's plan ops leave them. */
export function scriptUsers(id: string, batch: Batch): User[] {
  const users: User[] = [];
  const rules = new Set<RuleId>();
  const seats = new Set<number>();
  for (const use of batch.index().usesOf(id)) {
    if (use.where === 'computer') seats.add(use.seat);
    else if ('rule' in use) rules.add(use.rule);
    else if (!batch.deleted.has(use.place))
      users.push({ text: `place ${use.place}, which follows it`, line: false });
  }
  for (const [seat, plan] of writtenPlans(batch)) {
    if (planNames(plan, id)) seats.add(seat);
    else seats.delete(seat);
  }
  for (const rule of rules) users.push(...ruleUsers(rule, id, batch));
  for (const seat of [...seats].sort((a, b) => a - b))
    users.push({ text: `the plan of seat ${seat}`, line: false });
  return users;
}

/** Whether briefing page `id` names text `text` once the batch is applied: a page the batch deletes
 *  names nothing, one it writes whole names what it writes. */
function pageNames(id: PageId, text: TextId, batch: Batch): boolean {
  if (batch.deleted.has(id)) return false;
  const written = batch.pages.get(id);
  if (written === undefined) return true;
  return (
    'layout' in written && written.layout.some((block) => blockTexts(block).some((each) => each.id === text))
  );
}

/** The part of a question a text is: its title, its longer text, or the words of one of its answers. */
function questionPart(use: QuestionField): string {
  switch (use.field) {
    case 'title':
      return 'title';
    case 'text':
      return 'longer text';
    case 'answer':
      return `answer ${use.answer} words`;
  }
}

/** What names text `id` once the batch is applied: seats, rules, groups, counters' options, buttons,
 *  questions and briefing pages. */
export function textUsers(id: TextId, batch: Batch): User[] {
  const users: User[] = [];
  const rules = new Set<RuleId>();
  for (const use of batch.textUses().get(id) ?? []) {
    switch (use.kind) {
      case 'seatName':
      case 'seatShortName':
        users.push({ text: `the name of seat ${use.seat}`, line: false });
        break;
      case 'objective':
      case 'line':
        rules.add(use.rule);
        break;
      case 'groupName':
        if (!batch.deleted.has(use.group))
          users.push({ text: `the name of group ${use.group}`, line: false });
        break;
      case 'option':
        if (!batch.deleted.has(use.counter))
          users.push({ text: `the option of counter ${use.counter}`, line: false });
        break;
      case 'button':
        if (!batch.deleted.has(use.button)) {
          const part = use.field === 'text' ? 'caption' : 'hover text';
          users.push({ text: `the ${part} of button ${use.button}`, line: false });
        }
        break;
      case 'question':
        if (!batch.deleted.has(use.question))
          users.push({ text: `the ${questionPart(use)} of question ${use.question}`, line: false });
        break;
      case 'page':
        if (pageNames(use.page, id, batch)) users.push({ text: `briefing page ${use.page}`, line: false });
        break;
    }
  }
  for (const rule of rules) users.push(...ruleUsers(rule, id, batch));
  return [...new Map(users.map((user) => [user.text, user])).values()];
}

/**
 * Why entity `id` cannot be deleted: what names it. With `remove_lines` the rules' lines go with it
 * and only what is no rule line refuses.
 */
export function inUseProblem(
  id: string,
  users: readonly User[],
  removeLines: boolean,
  path: JsonPath,
): Problem[] {
  const blocking = removeLines ? users.filter((user) => !user.line) : users;
  if (blocking.length === 0) return [];
  const named = blocking.map((user) => user.text).join(', ');
  const others = blocking.filter((user) => !user.line).map((user) => user.text);
  const advice = removeLines
    ? `, which "uses": "remove_lines" cannot take away: it removes rule lines only. Clear those first, or keep ${id}.`
    : others.length === 0
      ? `. Write "uses": "remove_lines" to delete those lines with it, or rewrite those rules in this batch.`
      : others.length === blocking.length
        ? `. Clear those first, or keep ${id}.`
        : `. "uses": "remove_lines" deletes the rule lines with it; ${others.join(', ')} must be cleared first.`;
  return [problem(path, 'inUse', `${id} is named by ${named}${advice}`)];
}

/** The indexes `deleteLine` takes to remove every line of `rule` naming `id`: conditions, and the
 *  first line of each action row holding one, highest first so earlier indexes stay put. */
function namingRows(rule: Rule, id: string, own: ReturnType<typeof ownGroups>) {
  const conditions = rule.conditions
    .map((line, index) => ({ line, index }))
    .filter(({ line }) => GOAL_FIELDS[line.kind].some((field) => names(field, storedIn(line, field), id)))
    .map(({ index }) => index);
  const named = (index: number): boolean => {
    const line = rule.actions[index];
    return (
      line !== undefined && RESULT_FIELDS[line.kind].some((field) => names(field, storedIn(line, field), id))
    );
  };
  const actions = actionRows(rule.actions, own)
    .filter((row) => Array.from({ length: row.count }, (_, at) => row.index + at).some(named))
    .map((row) => row.index);
  return { conditions: conditions.reverse(), actions: actions.reverse() };
}

/**
 * Removes from `draft` every line of rules `rules` that names `id`, through the editor's line deletion:
 * an action row goes whole where a line of it names `id`. Reports each rule as changed, and the rules
 * left without actions or conditions.
 */
export function removeNamingLines(draft: Draft, id: string, rules: readonly RuleId[]): void {
  for (const ruleId of rules) {
    const before = ruleIn(draft.script, ruleId);
    if (before === undefined) continue;
    const { conditions, actions } = namingRows(before, id, ownGroups(draft.script));
    if (conditions.length + actions.length === 0) continue;
    let script = draft.script;
    for (const index of actions) script = deleteLine(script, ruleId, 'actions', index).script;
    for (const index of conditions) script = deleteLine(script, ruleId, 'conditions', index).script;
    draft.script = script;
    draft.parts.add('rules');
    const touch: Touch = { type: 'rule', id: ruleId, change: 'linesRemoved', before, naming: id };
    draft.touched.push(touch);
    const after = ruleIn(script, ruleId);
    if (after === undefined) continue;
    if (after.actions.length === 0 && before.actions.length > 0)
      draft.notes.push(`${ruleId} has no actions left; give it some or delete it.`);
    if (after.conditions.length === 0 && before.conditions.length > 0) {
      const fires = after.require === 'any' ? 'never fires' : 'fires as soon as it is on';
      draft.notes.push(`${ruleId} lost its last condition and now ${fires}.`);
    }
  }
}

/** The stored rules whose lines name `id`: those `removeNamingLines` looks into. */
export const lineRulesOf = (id: string, batch: Batch): RuleId[] => [
  ...new Set(
    batch
      .index()
      .usesOf(id)
      .flatMap((use) => (use.where === 'line' ? [use.rule] : [])),
  ),
];
