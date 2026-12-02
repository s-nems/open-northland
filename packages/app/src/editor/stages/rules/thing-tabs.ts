import type { MapModel, MapScopeModel } from '@open-northland/editor/model';
import type {
  PlanUse,
  ScriptEdit,
  ScriptIndex,
  TextScriptEdit,
  ThingLine,
} from '@open-northland/editor/rules';
import type { TextEdit } from '@open-northland/editor/texts';
import type { Folder, FolderId, Group, Place, ScriptDocument } from '@open-northland/map-format';
import type { EditorMessages } from '../../../i18n/editor/index.js';
import { nodeBounds } from '../../../view/picking.js';
import type { Clothing } from '../../units/clothing.js';
import { createGroupsTab } from './groups/tab.js';
import type { UseCandidate } from './list/use-candidates.js';
import { type GuardedMap, placeBox, type RuleMarks, type TabMarks } from './map-marks.js';
import { createPlacesTab } from './places/tab.js';
import type { TributeGoodChoice } from './reading/choices.js';
import type { RuleReading } from './reading/reading.js';
import { createSignalsTab } from './signals/tab.js';
import type { ThingTab } from './things/tab.js';

/** The tabs of the stage's left column, in their order. */
export const RULES_TABS = ['rules', 'places', 'groups', 'signals', 'addons'] as const;
export type RulesTab = (typeof RULES_TABS)[number];

/** The tabs of the Reguły stage that list things, each its own. */
export type ThingTabId = Extract<RulesTab, 'signals' | 'places' | 'groups'>;

export interface ThingTabsDeps {
  readonly words: EditorMessages;
  readonly model: MapModel;
  /** The main map or the sub-map the view shows, which the stage edits. */
  readonly scope: MapScopeModel;
  readonly reading: RuleReading;
  readonly index: ScriptIndex;
  /** The goods a tribute may ask for. */
  readonly goods: readonly TributeGoodChoice[];
  /** The looks a people group may wear. */
  readonly clothing: Clothing;
  /** The editor's frame, which a popover keeps inside. */
  readonly frame: () => HTMLElement;
  readonly commit: (edit: ScriptEdit) => void;
  readonly commitText: (edit: TextScriptEdit) => void;
  /** Commit a script edit with the briefing edit `made`, as one undo step named as `made` is. */
  readonly commitPage: (edit: ScriptEdit, made: TextEdit) => void;
  readonly toast: (text: string) => void;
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
  /** Open the computer plan of `use.seat` in Gracze, the keyboard on the field `use.path`, with the
   *  trail back here, where `back` gives the keyboard back. */
  readonly openPlan: (use: PlanUse, back: () => void) => void;
  /** Show on the Reguły tab the rules that name `candidate`. */
  readonly showUsers: (candidate: UseCandidate) => void;
  /** The folder a new rule goes into unless the author picks another. */
  readonly folder: () => FolderId | undefined;
  /** How the rule list names folder `folder`, the `at`-th. */
  readonly folderName: (folder: Folder, at: number) => string;
}

export interface ThingTabs {
  readonly signals: ThingTab<ScriptDocument['tributes'][number] | ScriptDocument['signals'][number]>;
  readonly places: ThingTab<Place>;
  readonly groups: ThingTab<Group>;
  /** Each tab of things by its tab, in the stage's order. */
  readonly all: readonly (readonly [ThingTabId, ThingTab<unknown>])[];
  /** What the map shows while tab `tab` is open. */
  marks(tab: ThingTabId): TabMarks;
  /** Open place or group `id` in its tab; whether one is listed. */
  openThing(id: string): boolean;
}

/**
 * The „Trybuty i sygnały”, „Miejsca” and „Grupy” tabs of the Reguły stage, made with what they share:
 * while one is open the map shows what it has chosen, a place or a group's members, and the view moves
 * to a thing chosen anew; a map pick armed for one thing ends once another is chosen.
 */
export function createThingTabs(deps: ThingTabsDeps): ThingTabs {
  const { map, marks } = deps;
  const nodes = nodeBounds(deps.scope.terrain);
  const clampX = (hx: number): number => Math.min(nodes.width - 1, Math.max(0, hx));
  const clampY = (hy: number): number => Math.min(nodes.height - 1, Math.max(0, hy));
  /** Node `(hx, hy)`, or the nearest node of the map for one off it, brought into view. */
  const revealNode = (hx: number, hy: number): void => map.reveal(clampX(hx), clampY(hy));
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
    scale: deps.scale,
    frame: deps.frame,
    openLine: deps.openLine,
    openPlan: deps.openPlan,
    showUsers: deps.showUsers,
  };
  const signals = createSignalsTab({
    ...shared,
    goods: deps.goods,
    commitText: deps.commitText,
    reveal: () => deps.reveal('signals'),
    folder: deps.folder,
    folderName: deps.folderName,
  });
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
        if (first !== undefined) revealNode(first.hx, first.hy);
      }),
  });
  const tabs: ThingTabs = {
    signals,
    places,
    groups,
    all: [
      ['signals', signals],
      ['places', places],
      ['groups', groups],
    ],
    marks(tab) {
      const place = tab === 'places' ? places.chosen() : null;
      const group = tab === 'groups' ? groups.chosen() : null;
      if (place !== null) return { kind: 'place', place };
      if (group !== null) return { kind: 'group', group };
      // A tribute's or a signal's form names no place.
      return { kind: 'none' };
    },
    openThing: (id) => places.open(id) || groups.open(id),
  };
  return tabs;
}
