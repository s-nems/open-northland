import type { MapScopeModel } from '@open-northland/editor/model';
import { groupOf, untaggedCounters } from '@open-northland/editor/players';
import { type ScriptIndex, scriptIndex } from '@open-northland/editor/rules';
import { type GroupId, idNumber, type RuleId, type ScriptDocument } from '@open-northland/map-format';
import { button, element, write } from '../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { bcp47Tag, countText, formatMessage } from '../../../../i18n/index.js';
import { KEY_ATTRIBUTE } from '../../../controls/control-key.js';
import { noteLine } from '../../../controls/note.js';
import { shownMapText } from '../../../shell/map-text.js';
import { inspectorRow, type SectionView } from '../inspector/parts.js';

type Unit = ScriptDocument['units'][number];

/** The rule links „Używają go reguły” shows at most. An editor design
 *  value of the specification. */
const MOST_RULE_LINKS = 6;
/** The section the links stand in, the same for every kind of thing so its fold holds across them. */
const SCRIPTS_SECTION = 'scripts';

export interface RuleLinksDeps {
  readonly words: EditorMessages;
  /** The main map or the sub-map the view shows, whose rules the links read. */
  readonly scope: MapScopeModel;
  /** Open group `id` in Reguły, leaving the way back here; `at` is the key of the link pressed. */
  readonly openGroup: (id: GroupId, at: string) => void;
  /** Open rule `id` in Reguły, leaving the way back here; `at` is the key of the link pressed. */
  readonly openRule: (id: RuleId, at: string) => void;
}

/** The rows of a selection's properties that lead into Reguły. */
export interface RuleLinks {
  /** „Skrypty” of `unit`: the groups it is in and the rules that use it. */
  of(unit: Unit): SectionView;
  /** „Skrypty” of several units: each group one of them is in; null where none is in a group. */
  groupsOf(units: readonly Unit[]): SectionView | null;
  /** Rules `ids` as links that open each, up to six, or `none` without any. */
  ruleList(ids: readonly RuleId[], none: string): HTMLElement;
  /** Open rule `id` in Reguły, the keyboard coming back to the control of key `at`. */
  openRule(id: RuleId, at: string): void;
}

/**
 * The section „Skrypty”: „Grupy”, the groups a unit is in as links that open each group's form in Reguły,
 * or the line that says where a unit joins a group; and „Reguły”, the rules that name its group, or that
 * count the units of its owner no group holds while it is in none, up to six links `#n „name”` that open
 * the rule. The same links list the rules that wait for a chest.
 */
export function createRuleLinks(deps: RuleLinksDeps): RuleLinks {
  const own = deps.words.objects.select;
  const index: ScriptIndex = scriptIndex(deps.scope);
  const tag = bcp47Tag();
  const link = (text: string, key: string, run: () => void): HTMLButtonElement => {
    const control = button('editor-link');
    write(control, text);
    control.setAttribute(KEY_ATTRIBUTE, key);
    control.addEventListener('click', run);
    return control;
  };
  const groupLinks = (ids: readonly GroupId[]): HTMLElement => {
    const list = element('span', 'editor-objects__links');
    const { groups } = deps.scope.script;
    for (const id of ids) {
      const group = groups.find((each) => each.id === id);
      const name =
        group?.label === undefined
          ? formatMessage(deps.words.objects.groupQuestion.numbered, { number: idNumber(id) })
          : shownMapText(group.label);
      const key = `links.group.${id}`;
      list.append(link(name, key, () => deps.openGroup(id, key)));
    }
    return list;
  };
  /** The rules that use `unit`, in run order. */
  const rulesOf = (unit: Unit): RuleId[] => {
    const group = groupOf(unit);
    const ids =
      group === undefined
        ? untaggedCounters(deps.scope.script, unit.seat)
        : index.usesOf(group).flatMap((use) => (use.where === 'computer' ? [] : [use.rule]));
    return [...new Set(ids)].sort(
      (a, b) =>
        (index.rule(a)?.run ?? Number.POSITIVE_INFINITY) - (index.rule(b)?.run ?? Number.POSITIVE_INFINITY),
    );
  };
  const ruleText = (id: RuleId): string => {
    const found = index.rule(id);
    if (found === undefined) return id;
    const number = formatMessage(deps.words.rules.list.number, { number: found.run + 1 });
    return found.rule.label === undefined
      ? number
      : formatMessage(own.ruleLink, { number, name: shownMapText(found.rule.label) });
  };
  const ruleList = (ids: readonly RuleId[], none: string): HTMLElement => {
    if (ids.length === 0) return noteLine(none);
    const used = element('span', 'editor-objects__links');
    for (const id of ids.slice(0, MOST_RULE_LINKS)) {
      const key = `links.rule.${id}`;
      used.append(link(ruleText(id), key, () => deps.openRule(id, key)));
    }
    const more = ids.length - MOST_RULE_LINKS;
    if (more > 0) {
      const rest = element('span', 'editor-note');
      write(rest, countText(own.usedByMore, more, tag));
      used.append(rest);
    }
    return used;
  };
  return {
    ruleList,
    openRule: (id, at) => deps.openRule(id, at),
    of(unit) {
      const group = groupOf(unit);
      const groups = group === undefined ? noteLine(own.noGroups) : groupLinks([group]);
      const used = inspectorRow(own.rules, [ruleList(rulesOf(unit), own.usedByNone)]);
      // A signpost joins no group.
      const rows = unit.kind === 'signpost' ? [used] : [inspectorRow(own.groups, [groups]), used];
      return { id: SCRIPTS_SECTION, title: own.scripts, rows };
    },
    groupsOf(units) {
      const ids = [...new Set(units.flatMap((unit) => groupOf(unit) ?? []))];
      if (ids.length === 0) return null;
      return { id: SCRIPTS_SECTION, title: own.scripts, rows: [inspectorRow(own.groups, [groupLinks(ids)])] };
    },
  };
}
