import {
  type Folder,
  GOAL_FIELDS,
  RESULT_FIELDS,
  type RuleId,
  type ScriptDocument,
} from '@open-northland/map-format';
import { isDivider } from '../script/divider.js';
import { ruleStep, type ScriptEdit } from '../script/edit.js';
import { addLine, type ListedLine, withoutLine } from '../script/lines.js';
import { replaceReferents } from '../script/references.js';
import { type Paced, type PacedEdit, pacedEdit } from '../script/repeat.js';
import { LINK_KINDS, type LinkKind, linkKindOf } from '../script/rule-links.js';
import {
  addRule,
  type RulePlace,
  type RuleRefusal,
  ruleEdit,
  ruleOf,
  setRule,
  withRule,
} from '../script/rules.js';
import type { ScriptIndex } from '../script/used-by.js';
import type { FlowCard, FlowLink } from './flow.js';

/** Two rules and how one leads to the other, read as the flow reads its links: cause to effect. */
export interface RuleLinkEnds {
  readonly from: RuleId;
  readonly to: RuleId;
  readonly kind: LinkKind;
}

/** The links a rule draws to itself that the flow shows, as a mark on its card. */
const SELF_KINDS: readonly LinkKind[] = ['on', 'off'];

/** The line a link drawn from a rule to rule `to` writes into the drawing rule: it switches `to` on or
 *  off, runs its actions, shows it in the mission objectives, or waits until `to` has fired. */
export function drawnLine(to: RuleId, kind: LinkKind): ListedLine {
  switch (kind) {
    case 'on':
      return { list: 'actions', line: { kind: 'switchOnRule', rule: to } };
    case 'runs':
      return { list: 'actions', line: { kind: 'runRuleActions', rule: to } };
    case 'off':
      return { list: 'actions', line: { kind: 'switchOffRule', rule: to } };
    case 'shown':
      return { list: 'actions', line: { kind: 'setRuleVisible', rule: to, visible: true } };
    case 'waits':
      return { list: 'conditions', line: { kind: 'ruleLastHeld', rule: to } };
  }
}

/** The link the flow derives from a line of `kind` drawn from rule `from` to rule `to`: the waiting rule
 *  is the effect, so a `waits` link runs from `to` back to `from`. */
export const derivedLink = (from: RuleId, to: RuleId, kind: LinkKind): RuleLinkEnds =>
  kind === 'waits' ? { from: to, to: from, kind } : { from, to, kind };

/** The kinds a link from rule `from` to rule `to` may be: to itself only switching itself on or off,
 *  the links the flow shows of a rule and itself. */
export const listedKinds = (from: RuleId, to: RuleId): readonly LinkKind[] =>
  from === to ? SELF_KINDS : LINK_KINDS;

/** Whether rule `id` is one the flow shows: in the script and no divider, which a line would turn into
 *  an ordinary rule. */
function inFlow(index: ScriptIndex, id: RuleId): boolean {
  const found = index.rule(id);
  return found !== undefined && !isDivider(index, found.rule);
}

/** The kinds of `listedKinds` a link drawn from rule `from` to rule `to` may add: those whose line
 *  `from` does not hold yet, none where either end is not in the flow. */
export function drawableKinds(index: ScriptIndex, from: RuleId, to: RuleId): readonly LinkKind[] {
  if (!inFlow(index, from) || !inFlow(index, to)) return [];
  const held = new Set<LinkKind | undefined>();
  for (const use of index.usesOf(to))
    if (use.where === 'line' && use.rule === from) held.add(linkKindOf(index, use));
  return listedKinds(from, to).filter((kind) => !held.has(kind));
}

/** Rule `from` with the line of a link of `kind` to rule `to` added last: one step. */
export function drawLink(script: ScriptDocument, from: RuleId, to: RuleId, kind: LinkKind): PacedEdit {
  return { ...addLine(script, from, drawnLine(to, kind)), step: ruleStep('newLink') };
}

/** Whether the lines behind `link` may be taken out from its arrow, where it draws as one: a link of
 *  two rules. A tribute and a count of bundled links stand for lines elsewhere. */
export const removableLink = (link: FlowLink): link is FlowLink & RuleLinkEnds =>
  link.kind !== 'tribute' && !link.bundledAtFrom && !link.bundledAtTo;

/** The lines behind `link`: the actions of `link.from` that name `link.to` in its kind, or for `waits`
 *  the conditions of `link.to` that name `link.from`. `named` is the rule they name, at the arrow's
 *  head but for a wait, where it stands at the tail. */
export interface LinkLines {
  readonly holder: RuleId;
  readonly named: RuleId;
  readonly list: ListedLine['list'];
  /** Each line's index in `list` and the field that names `named`. */
  readonly lines: readonly { readonly index: number; readonly field: string }[];
}

/** The end of `link` at the rule its lines name: a wait's lines stand in the waiting rule, its `to`. */
export const namedEnd = (link: RuleLinkEnds): 'from' | 'to' => (link.kind === 'waits' ? 'from' : 'to');

export function linkLines(index: ScriptIndex, link: RuleLinkEnds): LinkLines {
  const waits = namedEnd(link) === 'from';
  const holder = waits ? link.to : link.from;
  const named = waits ? link.from : link.to;
  const list: ListedLine['list'] = waits ? 'conditions' : 'actions';
  const lines: { index: number; field: string }[] = [];
  for (const use of index.usesOf(named)) {
    if (
      use.where === 'line' &&
      use.rule === holder &&
      use.list === list &&
      linkKindOf(index, use) === link.kind
    )
      lines.push({ index: use.index, field: use.field });
  }
  return { holder, named, list, lines };
}

/** The script without every line behind `link` (`linkLines`), but a line that draws among several
 *  rules, which only leaves the named one out. One step. */
export function removeLink(script: ScriptDocument, index: ScriptIndex, link: RuleLinkEnds): PacedEdit {
  const { holder, named, list, lines } = linkLines(index, link);
  const leaveOut = (referent: string | number): null | undefined => (referent === named ? null : undefined);
  // From the last line up, so each index still points at its line.
  let paced: Paced = { rule: ruleOf(script, holder), pause: null };
  for (const at of [...new Set(lines.map((line) => line.index))].sort((a, b) => b - a)) {
    const drawing = list === 'actions' ? paced.rule.actions[at] : undefined;
    const kept =
      drawing === undefined ? undefined : replaceReferents(drawing, RESULT_FIELDS[drawing.kind], leaveOut);
    if (kept !== undefined && kept.kind === 'switchOnRandomRules' && kept.rules !== null) {
      const actions = paced.rule.actions.map((line, each) => (each === at ? kept : line));
      paced = { rule: { ...paced.rule, actions }, pause: paced.pause };
      continue;
    }
    const next = withoutLine(script, paced.rule, list, at);
    paced = { rule: next.rule, pause: next.pause ?? paced.pause };
  }
  return pacedEdit(script, holder, 'deleteLink', paced);
}

/** What hooking `link`'s named end onto another rule does: nothing on the rule it names already, a
 *  refusal where the holder holds that link to the rule already or may not draw it there
 *  (`drawableKinds`), else the edit. */
export type Retarget =
  | { readonly kind: 'same' }
  | { readonly kind: 'refused' }
  | { readonly kind: 'edit'; readonly edit: ScriptEdit; readonly link: RuleLinkEnds };

/** Whether hooking `link`'s named end onto rule `to` changes nothing, is refused or may go. */
export function retargetOutcome(
  index: ScriptIndex,
  link: RuleLinkEnds,
  to: RuleId,
): Exclude<Retarget['kind'], 'edit'> | 'allowed' {
  const { holder, named, lines } = linkLines(index, link);
  if (to === named) return 'same';
  return lines.length > 0 && drawableKinds(index, holder, to).includes(link.kind) ? 'allowed' : 'refused';
}

/** Each line behind `link` naming rule `to` instead, of its kind and in its place: one step. */
export function retargetLink(
  script: ScriptDocument,
  index: ScriptIndex,
  link: RuleLinkEnds,
  to: RuleId,
): Retarget {
  const outcome = retargetOutcome(index, link, to);
  if (outcome !== 'allowed') return { kind: outcome };
  const { holder, named, list, lines } = linkLines(index, link);
  const fieldAt = new Map(lines.map((line) => [line.index, line.field]));
  const rename = (referent: string | number): RuleId | undefined => (referent === named ? to : undefined);
  const next = withRule(script, holder, (rule) =>
    list === 'conditions'
      ? {
          ...rule,
          conditions: rule.conditions.map((line, at) => {
            const field = fieldAt.get(at);
            const fields = GOAL_FIELDS[line.kind].filter((each) => each.name === field);
            return field === undefined ? line : replaceReferents(line, fields, rename);
          }),
        }
      : {
          ...rule,
          actions: rule.actions.map((line, at) => {
            const field = fieldAt.get(at);
            const fields = RESULT_FIELDS[line.kind].filter((each) => each.name === field);
            return field === undefined ? line : replaceReferents(line, fields, rename);
          }),
        },
  );
  return {
    kind: 'edit',
    edit: ruleEdit(script, next, ruleStep('moveLink')),
    link: derivedLink(holder, to, link.kind),
  };
}

/**
 * A new rule right after rule `from` of the flow in its folder, off at the start, which `from` switches
 * on as its last action: one step. Refused, the script as it was, once the rule ids ran out.
 */
export function addFollowing(
  script: ScriptDocument,
  index: ScriptIndex,
  from: RuleId,
): ScriptEdit & { readonly rule: RuleId | null; readonly refused: RuleRefusal | null } {
  const step = ruleStep('newRule');
  const folder = script.folders.find((each) => each.rules.some((rule) => rule.id === from));
  if (folder === undefined || !inFlow(index, from)) throw new Error(`rules: the flow has no rule ${from}`);
  const at = folder.rules.findIndex((rule) => rule.id === from) + 1;
  const made = addRule(script, { folder: folder.id, at });
  if (made.rule === null) return { ...ruleEdit(script, script, step), rule: null, refused: made.refused };
  const off = setRule(made.script, made.rule, { setting: 'active', value: false }).script;
  const linked = addLine(off, from, drawnLine(made.rule, 'on')).script;
  return { ...ruleEdit(script, linked, step), rule: made.rule, refused: null };
}

/** Whether `card`'s rule is on at the start once it is dropped in the first column (`inStart`) or out
 *  of it; null where it already is. */
export function startDrop(card: FlowCard, inStart: boolean): boolean | null {
  const active = card.entry === 'start';
  return active === inStart ? null : inStart;
}

/** Where a card dropped in its own column goes in its folder's rule order: nowhere on its own place,
 *  refused where neither card beside the line is in its folder, else a `moveRule` place. */
export type OrderDrop =
  | { readonly kind: 'none' }
  | { readonly kind: 'refused' }
  | { readonly kind: 'move'; readonly to: RulePlace };

/**
 * Rule `id`, of `folder`, dropped at insertion line `line` of `column`, its column's rules top down:
 * line 0 above the first card, `column.length` below the last. A column lists its rules in run order,
 * so the rule goes just before the card below the line, or else just after the card above it, and
 * stands at the line once the column is derived again.
 */
export function orderDrop(folder: Folder, id: RuleId, column: readonly RuleId[], line: number): OrderDrop {
  const own = column.indexOf(id);
  const from = folder.rules.findIndex((rule) => rule.id === id);
  if (own < 0 || from < 0 || line === own || line === own + 1) return { kind: 'none' };
  const inFolder = (rule: RuleId | undefined): number =>
    rule === undefined ? -1 : folder.rules.findIndex((each) => each.id === rule);
  const below = inFolder(column[line]);
  const above = inFolder(column[line - 1]);
  // Positions count the folder without the moved rule.
  const without = (at: number): number => (from < at ? at - 1 : at);
  const at = below >= 0 ? without(below) : above >= 0 ? without(above + 1) : null;
  if (at === null) return { kind: 'refused' };
  return at === from ? { kind: 'none' } : { kind: 'move', to: { folder: folder.id, at } };
}
