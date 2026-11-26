import type { Group, GroupId, ScriptDocument, Unit } from '@open-northland/data/map-format';
import { freeLabel, type MapModel } from '@open-northland/editor/model';
import {
  addGroup,
  type GroupKind,
  groupMembers,
  groupRefusal,
  type ScriptEdit,
  type ScriptIndex,
  type ThingRefusal,
} from '@open-northland/editor/rules';
import { element, setHidden } from '../../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { bcp47Tag, formatMessage, messages, pluralForm } from '../../../../../i18n/index.js';
import { nodeBounds } from '../../../../../view/picking.js';
import { notBuiltCard } from '../../../shell/panels.js';
import type { GuardedMap, RuleMarks } from '../map-marks.js';
import type { RuleReading } from '../reading.js';
import type { MapPickDeps } from '../slots/map-picks.js';
import { computerSeats, computerUsers, rulesNaming, type ThingLine } from '../things/lines.js';
import type { ThingSection } from '../things/lists.js';
import { createThingTab, listChange, type ThingChange, type ThingTab } from '../things/tab.js';
import type { UseCandidate } from '../uses.js';
import { createGroupForm } from './form.js';

/** The kinds in the tab's order (UI.md "Points, areas, groups, recipes"). */
const KINDS: readonly GroupKind[] = ['people', 'buildings', 'vehicles', 'animals'];
const NONE: readonly Group[] = [];
const NO_MEMBERS: readonly Unit[] = [];

export interface GroupsTabDeps {
  readonly words: EditorMessages;
  readonly model: MapModel;
  readonly reading: RuleReading;
  readonly index: ScriptIndex;
  readonly commit: (edit: ScriptEdit) => void;
  readonly toast: (text: string) => void;
  /** The interface scale of the editor's plane, which a dialog's own plane takes. */
  readonly scale: () => number;
  /** Show this tab, before the keyboard goes into it. */
  readonly reveal: () => void;
  /** Open the rule of `line` on the Reguły tab, the keyboard on that line. */
  readonly openLine: (line: ThingLine) => void;
  /** Show on the Reguły tab the rules that name `candidate`. */
  readonly showUsers: (candidate: UseCandidate) => void;
  readonly map: GuardedMap;
  readonly marks: RuleMarks;
  /** The tab shows `group` with its placed `members`, chosen `anew` when another one than before; null
   *  for none. */
  readonly shown: (group: Group | null, members: readonly Unit[], anew: boolean) => void;
}

/** The group a member change from `before` to `now` moved a placed unit into or out of; undefined when
 *  no unit's group changed. */
function memberChange(before: ScriptDocument, now: ScriptDocument): Group | undefined {
  const groupOf = (unit: Unit | undefined) =>
    unit !== undefined && 'group' in unit ? unit.group : undefined;
  const length = Math.min(before.units.length, now.units.length);
  for (let at = 0; at < length; at++) {
    const was = before.units[at];
    const is = now.units[at];
    if (was === is || groupOf(was) === groupOf(is)) continue;
    const id = groupOf(is) ?? groupOf(was);
    const group = now.groups.find((each) => each.id === id);
    if (group !== undefined) return group;
  }
  return undefined;
}

/**
 * The „Grupy” tab (UI.md "Points, areas, groups, recipes"): the groups of the main map by kind, each list
 * with „Dodaj”, which makes a group at once under a free name, and per row the name, how many the map
 * places in it and „14 reguł” or „bez reguł”; the chosen one's form beside them.
 */
export function createGroupsTab(deps: GroupsTabDeps): ThingTab<Group> {
  const { words, model, reading, index } = deps;
  const own = words.rules.groups;
  const { slots, things } = words.rules;
  const { values } = words.rules.vocabulary;
  const tag = bcp47Tag();
  const scope = model.main;
  const script = (): ScriptDocument => scope.script;
  /** A group as running text names it: „„Bjarni””, or „grupa 200” without a name. */
  const nameOf = (group: Group): string =>
    group.label === undefined
      ? formatMessage(slots.groupNumber, { number: group.number })
      : formatMessage(values.quoted, { text: group.label });
  /** The groups of each kind and the placed members of each group, read again only when new. */
  let heldGroups: ScriptDocument['groups'] | null = null;
  let byKind = new Map<GroupKind, Group[]>();
  let heldUnits: ScriptDocument['units'] | null = null;
  let members: ReadonlyMap<GroupId, readonly Unit[]> = new Map();
  const listed = (of: ScriptDocument, kind: GroupKind): readonly Group[] => {
    if (of.groups !== heldGroups) {
      heldGroups = of.groups;
      byKind = new Map();
      for (const group of of.groups) {
        const list = byKind.get(group.kind);
        if (list === undefined) byKind.set(group.kind, [group]);
        else list.push(group);
      }
    }
    return byKind.get(kind) ?? NONE;
  };
  const membersOf = (group: Group): readonly Unit[] => {
    const { units } = script();
    if (units !== heldUnits) {
      heldUnits = units;
      members = groupMembers(units);
    }
    return members.get(group.id) ?? NO_MEMBERS;
  };
  /** Why „Dodaj” makes nothing now, in words, or null. */
  const refusalText = (refused: ThingRefusal | null): string | null =>
    refused === null ? null : refused === 'listFull' ? slots.listFull : words.shell.noFreeId;
  const section = (kind: GroupKind): ThingSection => ({
    ...own.sections[kind],
    add: things.add,
    addTip: own.addTips[kind],
  });

  return createThingTab<GroupKind, Group>({ ...deps, script }, (actions) => {
    const detail = element('div', 'editor-thing-detail');
    const intro = notBuiltCard(own.intro.title, own.intro.text).card;
    const picks: MapPickDeps = {
      words: slots,
      map: deps.map,
      marks: deps.marks,
      nodes: nodeBounds(scope.terrain),
      scale: deps.scale,
      closeLabel: messages().hud.shell.close,
      taken: () => false,
      dialog: () => {},
    };
    const form = createGroupForm({
      words: words.rules,
      reading,
      index,
      script,
      actions,
      commit: deps.commit,
      toast: deps.toast,
      open: deps.openLine,
      showAll: (group) =>
        deps.showUsers({ referent: group.id, kind: 'group', name: group.label ?? String(group.number) }),
      picks,
      members: membersOf,
      name: nameOf,
    });
    detail.append(intro, form.element);

    return {
      kinds: KINDS,
      sections: {
        people: section('people'),
        buildings: section('buildings'),
        vehicles: section('vehicles'),
        animals: section('animals'),
      },
      listed,
      kindOf: (group) => group.kind,
      row(group) {
        const count = rulesNaming(index, group.id);
        const placed = membersOf(group).length;
        return {
          name: group.label ?? formatMessage(slots.groupNumber, { number: group.number }),
          detail: placed === 0 ? own.emptyAtStart : formatMessage(slots.members, { count: placed }),
          state:
            count === 0
              ? things.noRules
              : formatMessage(pluralForm(count, words.rules.list.rules, tag), { count }),
        };
      },
      refusal: (of) => refusalText(groupRefusal(of)),
      add(kind, note, made) {
        const refused = refusalText(groupRefusal(script()));
        if (refused !== null) {
          note.say(refused);
          return;
        }
        const proposed = freeLabel(listed(script(), kind), (number) =>
          formatMessage(slots.groupProposed, { number }),
        );
        const edit = addGroup(script(), kind, proposed);
        if (edit.id === null) {
          note.say(edit.refused === 'listFull' ? slots.listFull : words.shell.noFreeId);
          return;
        }
        deps.commit(edit);
        made(edit.id);
      },
      detail: {
        element: detail,
        show(group) {
          setHidden(intro, group !== null);
          setHidden(form.element, group === null);
          if (group !== null) form.show(group);
        },
        focusName: () => form.focusName(),
        focusOpened: () => form.focusName(),
        focusChanged: (was, group) => form.focusChanged(was, group),
        focusRule: (rule) => form.focusRule(rule),
      },
      changed(before, now): ThingChange<Group> | null {
        if (before.groups !== now.groups) return listChange(before.groups, now.groups);
        if (before.units === now.units) return null;
        const group = memberChange(before, now);
        return group === undefined ? null : { now: group, was: group };
      },
      deleting(group) {
        const name = nameOf(group);
        const said = own.deleting;
        const placed = membersOf(group).length;
        const seats = computerUsers(index, group.id);
        return {
          title: formatMessage(said.title, { name }),
          confirm: said.confirm,
          deleted: formatMessage(said.deleted, { name }),
          lines: said.lines,
          notes: [
            ...(placed === 0
              ? []
              : [formatMessage(pluralForm(placed, said.members, tag), { count: placed })]),
            ...(seats.length === 0
              ? []
              : [formatMessage(said.computer, { seats: computerSeats(seats, reading.names, words.rules) })]),
          ],
        };
      },
      documents: () => [scope.strings, scope.briefing],
      shown: (group, anew) => deps.shown(group, group === null ? NO_MEMBERS : membersOf(group), anew),
    };
  });
}
