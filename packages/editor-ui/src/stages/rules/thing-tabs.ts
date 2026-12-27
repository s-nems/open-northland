import type { MapModel, MapScopeModel } from '@open-northland/editor/model';
import type {
  PlanUse,
  ScriptEdit,
  ScriptEdits,
  ScriptIndex,
  TextScriptEdit,
  ThingLine,
} from '@open-northland/editor/rules';
import type { TextEdit } from '@open-northland/editor/texts';
import type { Button, Folder, FolderId, Group, Place, Question, RuleId } from '@open-northland/map-format';
import { nodeBounds } from '@open-northland/world-view/picking';
import type { EditorMessages } from '../../i18n/index.js';
import {
  type GuardedMap,
  placeBox,
  type RuleMarks,
  revealNode,
  type TabMarks,
} from '../../marks/rule-marks.js';
import type { TributeGoodChoice } from '../../reading/choices.js';
import type { RuleReading } from '../../reading/reading.js';
import type { Clothing } from '../../units/clothing.js';
import { createGroupsTab } from './groups/tab.js';
import type { UseCandidate } from './list/use-candidates.js';
import { createPlacesTab } from './places/tab.js';
import { type ActionsPart, type ActionsTab, createActionsTab } from './signals/actions-tab.js';
import { createButtonsTab } from './signals/button-tab.js';
import type { QuestionFiles } from './signals/question-form.js';
import { createQuestionsTab } from './signals/question-tab.js';
import { createSignalsTab, type SignalsTabKind, type SignalsTabThing } from './signals/tab.js';
import type { ThingTab } from './things/tab.js';

/** The tabs of the stage's left column, in their order. */
export const RULES_TABS = [
  'rules',
  'places',
  'groups',
  'tributes',
  'signals',
  'counters',
  'actions',
] as const;
export type RulesTab = (typeof RULES_TABS)[number];

/** The tabs of the Reguły stage that list things, each its own. */
export type ThingTabId = Exclude<RulesTab, 'rules'>;

export interface ThingTabsDeps {
  readonly words: EditorMessages;
  readonly model: MapModel;
  /** The main map or the sub-map the view shows, which the stage edits. */
  readonly scope: MapScopeModel;
  readonly reading: RuleReading;
  readonly index: ScriptIndex;
  /** The goods a tribute may ask for, which a button's cost takes too. */
  readonly goods: readonly TributeGoodChoice[];
  /** The looks a people group may wear. */
  readonly clothing: Clothing;
  /** The editor's frame, which a popover keeps inside. */
  readonly frame: () => HTMLElement;
  readonly commit: (edit: ScriptEdit) => void;
  /** Commit a change of several maps' scripts as one undo step. */
  readonly commitScripts: (edits: ScriptEdits) => void;
  readonly commitText: (edit: TextScriptEdit) => void;
  /** Commit a script edit with the briefing edit `made`, as one undo step named as `made` is. */
  readonly commitPage: (edit: ScriptEdit, made: TextEdit) => void;
  readonly toast: (text: string) => void;
  /** A passing note of what a step took away, with „Cofnij”. */
  readonly toastUndo: (text: string) => void;
  /** The interface scale of the editor's plane, which a dialog's own plane takes. */
  readonly scale: () => number;
  readonly map: GuardedMap;
  readonly marks: RuleMarks;
  /** The tab open now. */
  readonly tab: () => RulesTab;
  /** Open tab `tab`, before the keyboard goes into it. */
  readonly reveal: (tab: ThingTabId) => void;
  /** Open the rule of `line` on the Reguły tab, the keyboard on that line. */
  readonly openLine: (line: ThingLine) => void;
  /** Open rule `rule` on the Reguły tab, the keyboard on its goal text. */
  readonly openGoal: (rule: RuleId) => void;
  /** Open the computer plan of `use.seat` in Gracze, the keyboard on the field `use.path`, with the
   *  trail back here, where `back` gives the keyboard back. */
  readonly openPlan: (use: PlanUse, back: () => void) => void;
  /** Show the map of scope `subMap` with rule `rule` open in Reguły. */
  readonly openRuleIn: (subMap: MapScopeModel['subMap'], rule: RuleId) => void;
  /** Show on the Reguły tab the rules that name `candidate`. */
  readonly showUsers: (candidate: UseCandidate) => void;
  /** The folder a new rule goes into unless the author picks another. */
  readonly folder: () => FolderId | undefined;
  /** How the rule list names folder `folder`, the `at`-th. */
  readonly folderName: (folder: Folder, at: number) => string;
  /** The map's files, which a question's picture is one of. */
  readonly files: () => QuestionFiles;
}

export interface ThingTabs {
  readonly tributes: ThingTab<SignalsTabThing>;
  readonly signals: ThingTab<SignalsTabThing>;
  readonly counters: ThingTab<SignalsTabThing>;
  readonly buttons: ThingTab<Button>;
  readonly questions: ThingTab<Question>;
  /** „Akcje”, whose switch shows `buttons` or `questions`. */
  readonly actions: ActionsTab;
  readonly places: ThingTab<Place>;
  readonly groups: ThingTab<Group>;
  /** Each tab of things by its tab, in the stage's order. */
  readonly all: readonly (readonly [ThingTabId, ThingTab<unknown>])[];
  /** What the map shows while tab `tab` is open. */
  marks(tab: ThingTabId): TabMarks;
  /** Open place, group, button or question `id` in its tab, a button or a question in its part of
   *  „Akcje”; whether one is listed. */
  openThing(id: string): boolean;
}

/**
 * The „Miejsca”, „Grupy”, „Trybuty”, „Sygnały”, „Liczniki” and „Akcje” tabs of the Reguły stage, made
 * with what they share:
 * while one is open the map shows what it has chosen, a place or a group's members, and the view moves
 * to a thing chosen anew; a map pick armed for one thing ends once another is chosen.
 */
export function createThingTabs(deps: ThingTabsDeps): ThingTabs {
  const { map, marks } = deps;
  const nodes = nodeBounds(deps.scope.terrain);
  /** What place `place` covers of the map wholly in view, or the nearest node of the map for one off it. */
  const fitPlace = (place: Place): void => map.fit(placeBox(place, nodes));
  /** The tab `own` shows a thing: the map draws it, an armed pick for another one ends, and one chosen
   *  `anew` comes into view through `bring`. */
  const shown = (own: ThingTabId, anew: boolean, bring: () => void): void => {
    if (deps.tab() !== own) return;
    map.check();
    marks.showTab(tabs.marks(own));
    if (anew) bring();
  };
  const shared = {
    words: deps.words,
    model: deps.model,
    scope: deps.scope,
    reading: deps.reading,
    index: deps.index,
    commit: deps.commit,
    toast: deps.toast,
    toastUndo: deps.toastUndo,
    scale: deps.scale,
    frame: deps.frame,
    openLine: deps.openLine,
    openPlan: deps.openPlan,
    showUsers: deps.showUsers,
  };
  const signalsTab = (kind: SignalsTabKind, tab: ThingTabId): ThingTab<SignalsTabThing> =>
    createSignalsTab({
      ...shared,
      kind,
      openGoal: deps.openGoal,
      openRuleIn: deps.openRuleIn,
      commitScripts: deps.commitScripts,
      goods: deps.goods,
      commitText: deps.commitText,
      reveal: () => deps.reveal(tab),
      folder: deps.folder,
      folderName: deps.folderName,
    });
  const tributes = signalsTab('tribute', 'tributes');
  const signals = signalsTab('signal', 'signals');
  const counters = signalsTab('counter', 'counters');
  /** „Akcje” open on `part`. */
  const revealPart = (part: ActionsPart): void => {
    actions.choose(part);
    deps.reveal('actions');
  };
  const buttons = createButtonsTab({
    ...shared,
    commitText: deps.commitText,
    goods: deps.goods,
    reveal: () => revealPart('buttons'),
    folder: deps.folder,
  });
  const questions = createQuestionsTab({
    ...shared,
    commitText: deps.commitText,
    reveal: () => revealPart('questions'),
    folder: deps.folder,
    files: deps.files,
  });
  const actions = createActionsTab(
    { words: deps.words, script: () => deps.scope.script, picked: () => deps.reveal('actions') },
    { buttons, questions },
  );
  const places = createPlacesTab({
    ...shared,
    nodes,
    reveal: () => deps.reveal('places'),
    map,
    marks,
    shown: (place, anew) => shown('places', anew, () => (place === null ? undefined : fitPlace(place))),
    follow: fitPlace,
  });
  const groups = createGroupsTab({
    ...shared,
    commitPage: deps.commitPage,
    clothing: deps.clothing,
    reveal: () => deps.reveal('groups'),
    map,
    marks,
    shown: (_group, members, anew) =>
      shown('groups', anew, () => {
        const first = members[0];
        if (first !== undefined) revealNode(map, nodes, first.hx, first.hy);
      }),
  });
  const tabs: ThingTabs = {
    tributes,
    signals,
    counters,
    buttons,
    questions,
    actions,
    places,
    groups,
    all: [
      ['places', places],
      ['groups', groups],
      ['tributes', tributes],
      ['signals', signals],
      ['counters', counters],
      ['actions', actions],
    ],
    marks(tab) {
      const place = tab === 'places' ? places.chosen() : null;
      const group = tab === 'groups' ? groups.chosen() : null;
      if (place !== null) return { kind: 'place', place };
      if (group !== null) return { kind: 'group', group };
      // A tribute's, a signal's, a counter's, a button's or a question's form names no place.
      return { kind: 'none' };
    },
    openThing: (id) => places.open(id) || groups.open(id) || actions.open(id),
  };
  return tabs;
}
