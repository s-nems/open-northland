import type { RuleId, Seat } from '@open-northland/data/map-format';
import type { History } from '@open-northland/editor/history';
import type { CatalogueText, MapModel, MapScopeModel } from '@open-northland/editor/model';
import {
  commitPlayersEdit,
  commitSeatDeletion,
  KITS,
  type ObjectMeasure,
} from '@open-northland/editor/players';
import { readEnding, scriptIndex } from '@open-northland/editor/rules';
import type { GoodIconPainter } from '../../../../hud/dom/good-art.js';
import { button, element, setHidden, write } from '../../../../hud/dom/parts/dom.js';
import { type EditorMessages, joinSentences } from '../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../i18n/index.js';
import { nodeBounds } from '../../../../view/picking.js';
import { focusBack } from '../../shell/armed.js';
import { focusedKey, focusKey, KEY_ATTRIBUTE } from '../../shell/control-key.js';
import type { PaneState } from '../../shell/layout.js';
import { createTabRow } from '../../shell/tab-row.js';
import type { ToastActions } from '../../shell/toast.js';
import type { ContentChoices } from '../rules/addons/choices.js';
import type { ContentNames } from '../rules/content-names.js';
import { createRuleMarks, guardPicks, type RulesMap } from '../rules/map-marks.js';
import { ruleReading } from '../rules/reading.js';
import { placeWhere } from '../rules/slots/entries.js';
import type { PlayerChoices } from './choices.js';
import { createStartComparison } from './compare/rows.js';
import { createCompareView } from './compare/view.js';
import type { PlayersContext, PlayersMap } from './context.js';
import { PLAN_KEY } from './detail.js';
import { createStartPlacing } from './placing.js';
import { createPlanView } from './plan/view.js';
import { createRoomTab } from './room.js';
import { COMPARE_KEY, createRosterTab } from './roster.js';
import { rowKey } from './seat-row.js';
import { START_KEYS } from './start-block.js';
import { teamNotice } from './team-pick.js';
import { createTeamsTab } from './teams.js';
import { travelTarget } from './travel.js';
import { createViewReader, type PlayersView, seatName } from './view.js';
import './players.css';

const PLAYERS_TABS = ['roster', 'teams', 'room'] as const;
/** The key of the link to how the match ends, which the way back from Reguły returns to. */
const ENDING_KEY = 'ending.change';
type PlayersTab = (typeof PLAYERS_TABS)[number];

export interface PlayersStageDeps {
  readonly words: EditorMessages;
  /** The open map. */
  readonly model: MapModel;
  /** The main map or the sub-map the view shows, which the stage edits. */
  readonly scope: MapScopeModel;
  readonly history: History;
  readonly choices: PlayerChoices;
  readonly toast: (text: string, actions?: ToastActions) => void;
  /** Open Reguły on how the match ends, leaving the way back here. */
  readonly openEnding: () => void;
  /** Open rule `rule` in Reguły, leaving the way back here. */
  readonly openRule: (rule: RuleId) => void;
  /** Open Reguły on the rules with a field left empty, leaving the way back here. */
  readonly openUnfilled: () => void;
  /** Centre the map on node `(hx, hy)`. */
  readonly centreOn: (hx: number, hy: number) => void;
  /** Bring node `(hx, hy)` into the view unless it shows already. */
  readonly reveal: (hx: number, hy: number) => void;
  /** Undo the last step, as Ctrl + Z does. */
  readonly undo: () => void;
  readonly map: PlayersMap;
  /** The editor's interface scale, which a dialog takes. */
  readonly scale: () => number;
  /** Paints a good's icon from the game's art. */
  readonly goodIcons: GoodIconPainter;
  /** What the plan's sentences name from the content, as the Reguły stage names it, and what its slots
   *  offer. */
  readonly ruleContent: ContentNames;
  readonly ruleChoices: ContentChoices;
  /** The map the plan draws its places on and picks new ones from. */
  readonly planMap: RulesMap;
  /** What each landscape object is to „Porównanie startów”. */
  readonly objectMeasure: ObjectMeasure;
  /** The editor's frame, which a popover keeps inside. */
  readonly frame: () => HTMLElement;
  /** Give the stage the wide layout while the plan or the comparison is open, or its side panel again. */
  readonly wide: (on: boolean) => void;
  /** Show or hide the map pane beside the plan or the comparison. */
  readonly togglePane: () => void;
  /** Leave the trail `label` in the status bar, whose way back `back` runs inside this stage. */
  readonly trail: (label: string, back: { readonly label: string; readonly run: () => void }) => void;
}

/** The Gracze stage. */
export interface PlayersStage {
  readonly element: HTMLElement;
  /** After an undo or redo of Gracze step `step`: open the tab it changed and put the keyboard on the
   *  control that shows the change. */
  travelled(step: CatalogueText): void;
  /** Open the roster on its first control: the count of players a map without them asks, else the first
   *  player. */
  openRoster(): void;
  /** Open the roster on `seat`: on its name, as a player's row of „Teksty reguł” leads here, or on its
   *  start, as the game's refusal of a player without a unit does. */
  openSeat(seat: Seat, at?: 'name' | 'start'): void;
  /** Open the roster on `seat` with its start armed for placing, as its „Postaw start” does. */
  placeStart(seat: Seat): void;
  /** Back from Reguły, where a link led: the keyboard returns to the link. */
  returned(): void;
  /** Open the computer plan of `seat`, the keyboard on the field `path` names, else on its first
   *  field to fill in, else on its way back. */
  openPlan(seat: Seat, path?: readonly (string | number)[]): void;
  /** Name what the map button of the plan and the comparison does now. */
  setPane(state: PaneState): void;
  /** The view shows another world: an open comparison measures it while the stage shows. */
  worldShown(): void;
  /** The stage shows again: an open comparison measures the map as it stands now. */
  opened(): void;
  /** The stage hides: the comparison lets go of what it measured. */
  left(): void;
  /** The popover or dialog open in the stage, which takes the keys. */
  openPopover(): { close(): void } | undefined;
  dispose(): void;
}

/**
 * The Gracze stage (UI.md "Gracze"): the line „Jak kończy się gra” with the way to Reguły, then the tabs
 * „Gracze i starty”, „Drużyny i stosunki” and „Ustawienia pokoju”. Every edit is one undo step through
 * the players model, and the stage follows the documents the model holds, an undo included.
 */
export function createPlayersStage(deps: PlayersStageDeps): PlayersStage {
  const { words, history, model, scope } = deps;
  const own = words.players;
  const read = createViewReader(model, scope, deps.choices, () => deps.map.world().hexes);
  /** The keyboard's place when a link led to another stage, which `returned` gives back. */
  let left: { readonly tab: PlayersTab; readonly key: string } | null = null;
  /** Keep the keyboard's place before a link leads to another stage. */
  const leave = (): void => {
    const key = focusedKey(panels[tab]);
    left = key === null ? null : { tab, key };
  };
  /** What is said beside a control about the last edit made there, by the control's key. */
  const notices = new Map<string, string>();
  const ctx: PlayersContext = {
    words,
    model,
    scope,
    choices: deps.choices,
    rules: scriptIndex(scope),
    read,
    commit(edit, at) {
      const before = read();
      commitPlayersEdit(model, history, edit);
      notices.clear();
      if (at !== undefined) ctx.tell(at, teamNotice(words, before, read()));
    },
    deleteSeat(deletion) {
      commitSeatDeletion(model, history, deletion);
      notices.clear();
    },
    tell(at, text) {
      if (text === '') return;
      const held = notices.get(at);
      notices.set(at, held === undefined ? text : joinSentences(words.shell, [held, text]));
    },
    told: (at) => notices.get(at) ?? '',
    undo: deps.undo,
    toast: deps.toast,
    centreOn: deps.centreOn,
    map: deps.map,
    goodIcons: deps.goodIcons,
    openRule(rule) {
      leave();
      deps.openRule(rule);
    },
    openUnfilled() {
      leave();
      deps.openUnfilled();
    },
    openPlan: (seat) => openPlan(seat),
    openCompare: () => openCompare(),
  };

  const root = element('div', 'editor-players');
  // Holds the keyboard where the control it returns to is gone.
  root.tabIndex = -1;
  const ending = element('p', 'editor-players__ending');
  const endingText = element('span', '');
  const endingChoice = element('b', '');
  endingText.append(own.ending.line, ' ', endingChoice);
  const toRules = button('editor-players__link');
  write(toRules, own.ending.change);
  toRules.setAttribute(KEY_ATTRIBUTE, ENDING_KEY);
  toRules.addEventListener('click', () => {
    left = { tab, key: ENDING_KEY };
    deps.openEnding();
  });
  ending.append(endingText, toRules);
  // How the match ends and the room belong to the main map; a sub-map's stage says so in their place.
  const onSubMap = scope.subMap !== null;
  if (onSubMap) {
    endingText.replaceChildren(words.subMaps.ending);
    setHidden(toRules, true);
  }
  let tab: PlayersTab = 'roster';
  const tabs = createTabRow(PLAYERS_TABS, own.tabs, own.tabsLabel, (next) => {
    tab = next;
    notices.clear();
    // A start waits for a click of the tab that armed it (UI.md "Placing a start").
    if (placing.armed() !== null) deps.map.cancel();
    render();
  });
  const placing = createStartPlacing(ctx, {
    changed: () => render(),
    ended(from, seat) {
      // Once the banner that held it is gone, the keyboard goes back where the map was armed from.
      queueMicrotask(() => {
        if (!root.isConnected || root.closest('[hidden]') !== null) return;
        const row = root.querySelector<HTMLElement>(`[${KEY_ATTRIBUTE}="${rowKey(seat, 'number')}"]`);
        const back = root.querySelector<HTMLElement>(`[${KEY_ATTRIBUTE}="${from ?? START_KEYS.place}"]`);
        focusBack(back ?? row ?? root);
      });
    },
  });
  const roster = createRosterTab(ctx, placing, deps.scale, () => showStarts(read()));
  const teams = createTeamsTab(ctx);
  const room = createRoomTab(ctx);
  const roomNote = element('p', 'editor-note editor-submaps__note');
  write(roomNote, words.subMaps.room);
  const panels: Record<PlayersTab, HTMLElement> = {
    roster: roster.element,
    teams: teams.element,
    room: onSubMap ? roomNote : room.element,
  };
  const body = element('div', 'editor-stage__body editor-players__scroll');
  body.append(...Object.values(panels));

  // „Plan komputera”: the wide layout in place of the tabs, while it is open.
  const reading = ruleReading(model, scope, ctx.rules, deps.ruleContent, words);
  const planMap = guardPicks(
    deps.planMap,
    () => scope.script,
    () => [planView.seat()],
  );
  const planMarks = createRuleMarks({
    map: planMap,
    index: ctx.rules,
    names: reading.names,
    script: () => scope.script,
    words: words.rules,
    where: (place) => placeWhere(place, { reading, words: words.rules }),
    nodes: nodeBounds(scope.terrain),
  });
  const planView = createPlanView({
    ctx,
    reading,
    choices: deps.ruleChoices,
    frame: deps.frame,
    scale: deps.scale,
    map: planMap,
    marks: planMarks,
    back: () => closePlan(),
    togglePane: deps.togglePane,
    trail: deps.trail,
  });
  // „Porównanie startów”: the wide layout in place of the tabs, while it is open.
  const comparison = createStartComparison(scope, deps.objectMeasure, deps.choices);
  /** Where the map stands, which a row of the comparison opens when it is hidden. */
  let pane: PaneState = 'side';
  const compareView = createCompareView({
    ctx,
    comparison,
    selected: () => roster.selected(),
    select(seat, at) {
      roster.select(seat);
      if (pane === 'closed') deps.togglePane();
      deps.centreOn(at.hx, at.hy);
      compareView.refresh();
    },
    place(seat) {
      closeWide();
      tab = 'roster';
      render();
      roster.reveal(seat, { row: 'place' });
      placing.arm(seat);
    },
    back: () => {
      closeWide();
      tab = 'roster';
      render();
      focusKey(root, COMPARE_KEY, root);
    },
    togglePane: deps.togglePane,
  });
  /** Whether the stage shows now: another stage's tab hides its panel. */
  const showing = (): boolean => root.isConnected && root.closest('[hidden]') === null;
  /** The wide view shown in place of the tabs, null while the tabs show. */
  let wide: 'plan' | 'compare' | null = null;
  root.append(ending, tabs.element, body, planView.element, compareView.element);

  function openWide(view: 'plan' | 'compare'): void {
    if (placing.armed() !== null) deps.map.cancel();
    wide = view;
    deps.wide(true);
  }
  /** The tabs again in the side layout, the map's pick of a wide view cancelled; a closed comparison
   *  lets go of what it measured. */
  function closeWide(): void {
    if (wide === null) return;
    if (wide === 'compare') comparison.release();
    wide = null;
    deps.map.cancel();
    deps.wide(false);
  }

  function openPlan(seat: Seat, path?: readonly (string | number)[]): void {
    openWide('plan');
    planView.show(seat);
    render();
    if (path !== undefined) planView.focusPath(path);
    else planView.focusStart();
  }
  /** „Wróć do listy graczy”: the seat's detail again, the keyboard on its way into the plan. */
  function closePlan(): void {
    const seat = planView.seat();
    closeWide();
    render();
    if (seat !== null) roster.reveal(seat, { key: PLAN_KEY });
  }

  /** The tabs again, from the plan as its way back leaves it. */
  function leaveWide(): void {
    if (wide === 'plan') closePlan();
    else closeWide();
  }

  function openCompare(): void {
    openWide('compare');
    render();
    compareView.focusStart();
  }

  function render(): void {
    for (const part of [ending, tabs.element, body]) setHidden(part, wide !== null);
    setHidden(planView.element, wide !== 'plan');
    setHidden(compareView.element, wide !== 'compare');
    if (wide === 'plan') {
      planView.refresh();
      return;
    }
    if (wide === 'compare') {
      showStarts(read());
      // Hidden behind another stage, the comparison measures again once the stage shows.
      if (showing()) compareView.refresh();
      return;
    }
    const view = read();
    if (!onSubMap) {
      const reading = readEnding(view.meta, view.script);
      const choice =
        reading.choice === 'eliminate' && view.kind === 'scenario'
          ? own.ending.choices.eliminateScenario
          : own.ending.choices[reading.choice];
      write(endingChoice, reading.waiting ? formatMessage(own.ending.waiting, { choice }) : choice);
    }
    tabs.update(tab, { roster: null, teams: null, room: null });
    for (const id of PLAYERS_TABS) setHidden(panels[id], id !== tab);
    showStarts(view);
    if (tab === 'roster') roster.show(view);
    else if (tab === 'teams') teams.show(view);
    else if (!onSubMap) room.show(view);
  }

  /** Each player's start on the map, the selected one ringed with its ground. */
  function showStarts(view: PlayersView): void {
    const selected = roster.selected();
    deps.map.starts(
      [...view.starts].flatMap(([seat, { headquarters: start }]) => {
        const entry = view.script.seats.find((row) => row.seat === seat);
        if (entry === undefined) return [];
        const closed = entry.type === 'none';
        const kit = KITS[placing.kitOf(view, seat)];
        const player = formatMessage(own.chip, { seat, name: seatName(view, entry) });
        return [
          {
            hx: start.hx,
            hy: start.hy,
            seat,
            colour: deps.map.ownerColour(seat),
            label: formatMessage(closed ? own.startMarkClosed : own.startMark, { player }),
            closed,
            selected: seat === selected,
            footprint: kit.footprint,
            ring: kit.ring,
          },
        ];
      }),
    );
  }

  // The stage follows the documents in place, an undo or redo of any stage's step included; the
  // documents one step changes are drawn once, after the step.
  let queued = false;
  const unlisten = model.listen((change) => {
    if (change.kind !== 'document' || queued) return;
    queued = true;
    queueMicrotask(() => {
      queued = false;
      render();
    });
  });
  render();

  const stage: PlayersStage = {
    element: root,
    travelled(step) {
      const seats = new Set(read().script.seats.map((entry) => entry.seat));
      const target = travelTarget(step, seats, tab);
      if (target === null) return;
      if (target.tab === 'plan') {
        openPlan(target.seat);
        planView.focus(target.key);
        return;
      }
      closeWide();
      tab = target.tab;
      render();
      if (target.tab === 'roster') {
        if ('list' in target) roster.focusFirst();
        else roster.reveal(target.seat, 'row' in target ? { row: target.row } : { key: target.key });
        // A start's step brings its headquarters into view, where the map shows what changed.
        const start =
          'key' in target && target.key.startsWith('start.') ? read().starts.get(target.seat) : undefined;
        if (start !== undefined) deps.reveal(start.headquarters.hx, start.headquarters.hy);
      } else if (target.tab === 'teams') teams.reveal(target);
      else room.focus(target.key);
    },
    openRoster() {
      leaveWide();
      tab = 'roster';
      render();
      roster.focusFirst();
    },
    openSeat(seat, at = 'name') {
      leaveWide();
      tab = 'roster';
      render();
      roster.reveal(seat, at === 'name' ? { row: 'name' } : { key: START_KEYS.place });
    },
    placeStart(seat) {
      stage.openSeat(seat, 'start');
      placing.arm(seat);
    },
    returned() {
      if (left === null) return;
      tab = left.tab;
      render();
      focusKey(root, left.key, root);
      left = null;
    },
    openPlan,
    setPane(state) {
      pane = state;
      planView.setPane(state);
      compareView.setPane(state);
    },
    worldShown() {
      if (wide === 'compare' && showing()) compareView.refresh();
    },
    opened() {
      if (wide === 'compare') compareView.refresh();
    },
    left: () => comparison.release(),
    openPopover: () => planView.popover() ?? undefined,
    dispose() {
      unlisten();
      comparison.release();
      planView.dispose();
    },
  };
  return stage;
}
