import { freeLabel, type MapContent, type MapScopeModel } from '@open-northland/editor/model';
import {
  addGroup,
  type GroupKind,
  groupRefusal,
  memberChange,
  type PlanUse,
  rulesNaming,
  type ScriptEdit,
  type ScriptIndex,
  type ThingLine,
} from '@open-northland/editor/rules';
import { groupViewsGone, type TextEdit } from '@open-northland/editor/texts';
import { bcp47Tag, countText, formatMessage } from '@open-northland/i18n';
import {
  type Group,
  idNumber,
  isPointOrArea,
  type ScriptDocument,
  type Unit,
} from '@open-northland/map-format';
import { element, setHidden } from '@open-northland/ui/parts/dom';
import type { EditorMessages } from '../../../i18n/index.js';
import { type GuardedMap, membersByGroup, type RuleMarks } from '../../../marks/rule-marks.js';
import { shownLabel } from '../../../reading/names.js';
import type { RuleReading } from '../../../reading/reading.js';
import { byNumber } from '../../../rule-lines/entries.js';
import { refusalText } from '../../../rule-lines/thing-refusal.js';
import { noteCard } from '../../../shell/frame/panels.js';
import { shownMapText } from '../../../shell/map-text.js';
import type { Clothing } from '../../../units/clothing.js';
import { THING_GLYPH } from '../kind-glyphs.js';
import type { UseCandidate } from '../list/use-candidates.js';
import type { ThingSection } from '../things/lists.js';
import { createThingTab, listChange, type ThingChange, type ThingTab } from '../things/tab.js';
import { createGroupClothing } from './clothing.js';
import { createGroupForm } from './form.js';

/** The kinds in the tab's order. */
const KINDS: readonly GroupKind[] = ['people', 'buildings', 'vehicles', 'animals'];
const NO_MEMBERS: readonly Unit[] = [];

export interface GroupsTabDeps {
  readonly words: EditorMessages;
  /** The open map, whose briefing views of a person name its groups. */
  readonly model: MapContent;
  /** The main map or the sub-map the view shows, which the stage edits. */
  readonly scope: MapScopeModel;
  readonly reading: RuleReading;
  readonly index: ScriptIndex;
  readonly commit: (edit: ScriptEdit) => void;
  /** Commit a script edit with the briefing edit `made`, as one undo step named as `made` is. */
  readonly commitPage: (edit: ScriptEdit, made: TextEdit) => void;
  readonly toast: (text: string) => void;
  /** A passing note of what a step took away, with „Cofnij”. */
  readonly toastUndo: (text: string) => void;
  /** The interface scale of the editor's plane, which a dialog's own plane takes. */
  readonly scale: () => number;
  /** Show this tab, before the keyboard goes into it. */
  readonly reveal: () => void;
  /** Open the rule of `line` on the Reguły tab, the keyboard on that line. */
  readonly openLine: (line: ThingLine) => void;
  /** Open the computer plan of `use.seat` in Gracze, the keyboard on the field `use.path`, with the
   *  trail back here, where `back` gives the keyboard back. */
  readonly openPlan: (use: PlanUse, back: () => void) => void;
  /** Show on the Reguły tab the rules that name `candidate`. */
  readonly showUsers: (candidate: UseCandidate) => void;
  readonly map: GuardedMap;
  readonly marks: RuleMarks;
  /** The looks a people group may wear. */
  readonly clothing: Clothing;
  /** The editor's frame, which a popover keeps inside. */
  readonly frame: () => HTMLElement;
  /** The tab shows `group` with its placed `members`, chosen `anew` when another one than before; null
   *  for none. */
  readonly shown: (group: Group | null, members: readonly Unit[], anew: boolean) => void;
}

/**
 * The „Grupy” tab: the groups of the main map by kind, each list with „Dodaj”, which makes a group at
 * once under a free name, and per row the name, how many the map places in it and „14 reguł” or „bez
 * reguł”; the chosen one's form beside them.
 */
export function createGroupsTab(deps: GroupsTabDeps): ThingTab<Group> {
  const { words, reading, index } = deps;
  const own = words.rules.groups;
  const { slots } = words.rules;
  const { values } = words.rules.vocabulary;
  const tag = bcp47Tag();
  const { scope } = deps;
  const script = (): ScriptDocument => scope.script;
  /** A group as running text names it after the word for a group: „„Bjarni””, or „nr 200” without a
   *  name. */
  const nameOf = (group: Group): string =>
    group.label === undefined
      ? formatMessage(values.numbered, { number: idNumber(group.id) })
      : formatMessage(values.quoted, { text: shownMapText(group.label) });
  const members = membersByGroup();
  const membersOf = (group: Group): readonly Unit[] => members(script().units).get(group.id) ?? NO_MEMBERS;
  const followersOf = (group: Group): string | null => {
    const places = script().places.filter((place) => isPointOrArea(place) && place.follows === group.id);
    if (places.length === 0) return null;
    return places
      .map((place) => shownLabel(place.label) ?? words.rules.places.unnamed[place.kind])
      .join(', ');
  };
  /** Why „Dodaj” makes nothing now, in words, or null. */
  const refusalOf = (of: ScriptDocument): string | null => {
    const refused = groupRefusal(of);
    return refused === null ? null : refusalText(words, refused);
  };
  const section = (kind: GroupKind): ThingSection => ({
    ...own.sections[kind],
    add: { ...own.addMenu[kind], icon: THING_GLYPH[kind] },
  });

  /** The scripts the member edits of this tab made, whose undo and redo this tab answers; a member edit
   *  made from a rule's slot stays the rule's. */
  const madeHere = new WeakSet<ScriptDocument>();
  const commitHere = (edit: ScriptEdit): void => {
    deps.commit(edit);
    madeHere.add(script());
  };
  /** The script an undo or redo ended a member pick on, which leaves the picked group as it was. */
  let pickEndedOn: ScriptDocument | null = null;

  return createThingTab<GroupKind, Group>({ ...deps, script }, (actions) => {
    const detail = element('div', 'editor-thing-detail');
    const intro = noteCard(own.intro.title, own.intro.text);
    const picks = { words: slots, map: deps.map, marks: deps.marks };
    const clothing = createGroupClothing({
      frame: deps.frame,
      words: words.objects.clothing,
      rules: words.rules,
      clothing: deps.clothing,
      script,
      members: membersOf,
      commit: deps.commit,
    });
    const form = createGroupForm({
      words: words.rules,
      shell: words.shell,
      reading,
      index,
      script,
      actions,
      commit: commitHere,
      pickEnded: () => {
        pickEndedOn = script();
      },
      toast: deps.toast,
      toastUndo: deps.toastUndo,
      open: deps.openLine,
      openPlan: deps.openPlan,
      showAll: (group) =>
        deps.showUsers({
          referent: group.id,
          kind: 'group',
          name: shownLabel(group.label) ?? String(idNumber(group.id)),
        }),
      picks,
      members: membersOf,
      name: nameOf,
      followers: followersOf,
      clothing,
    });
    detail.append(intro, form.element);

    return {
      label: own.intro.title,
      kinds: KINDS,
      sections: {
        people: section('people'),
        buildings: section('buildings'),
        vehicles: section('vehicles'),
        animals: section('animals'),
      },
      sources: (of) => [of.groups],
      kindOf: (group) => group.kind,
      order: byNumber,
      row(group) {
        const placed = membersOf(group).length;
        // Only a group some rule names is filled by the rules.
        const empty = rulesNaming(index, group.id) > 0 ? own.emptyAtStart : own.empty;
        return {
          name: shownLabel(group.label) ?? formatMessage(slots.groupNumber, { number: idNumber(group.id) }),
          detail: placed === 0 ? empty : formatMessage(slots.members, { count: placed }),
        };
      },
      refusal: refusalOf,
      add(kind, note, made) {
        const refused = refusalOf(script());
        if (refused !== null) {
          note.say(refused);
          return;
        }
        const proposed = freeLabel(actions.listed(kind), (number) =>
          formatMessage(slots.groupProposed, { number }),
        );
        const edit = addGroup(script(), kind, proposed);
        if (edit.id === null) {
          if (edit.refused !== null) note.say(refusalText(words, edit.refused));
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
        if (before.units === now.units || now === pickEndedOn) return null;
        if (!madeHere.has(before) && !madeHere.has(now)) return null;
        // A member pick goes on through its own undo and redo on the group it picks for.
        const group = memberChange(before, now, actions.chosen()?.id);
        return group === undefined ? null : { now: group, was: group };
      },
      deleting(group) {
        const name = nameOf(group);
        const said = own.deleting;
        const placed = membersOf(group).length;
        const followed = followersOf(group);
        const gone = groupViewsGone(deps.model, scope.subMap, group);
        const counted = (count: number, forms: typeof said.members): string[] =>
          count === 0 ? [] : [countText(forms, count, tag)];
        return {
          title: formatMessage(said.title, { name }),
          confirm: said.confirm,
          deleted: formatMessage(said.deleted, { name }),
          lines: said.lines,
          notes: [
            ...counted(placed, said.members),
            ...counted(gone?.views ?? 0, said.views),
            ...counted(gone?.moves ?? 0, said.moves),
            ...(followed === null ? [] : [formatMessage(said.followed, { places: followed })]),
          ],
          computer: said.computer,
        };
      },
      // The briefing's views of a person of the group and moves to it go with it, in the same step.
      commitDeletion(group, edit) {
        const views = groupViewsGone(deps.model, scope.subMap, group);
        if (views === null) deps.commit(edit);
        else deps.commitPage(edit, { ...views.edit, step: edit.step });
      },
      documents: () => [scope.texts, scope.briefing],
      shown: (group, anew) => deps.shown(group, group === null ? NO_MEMBERS : membersOf(group), anew),
      // Esc closes the clothing's choice before anything else of the tab.
      dialog: () => clothing.popover(),
    };
  });
}
