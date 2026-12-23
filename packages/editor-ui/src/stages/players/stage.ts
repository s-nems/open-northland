import type { Seat } from '@open-northland/data';
import type { History } from '@open-northland/editor/history';
import type { CatalogueText, MapModel, MapScopeModel } from '@open-northland/editor/model';
import {
  commitPlayersEdit,
  commitSeatDeletion,
  KITS,
  type ObjectMeasure,
  START_SURROUNDINGS_HEXES,
} from '@open-northland/editor/players';
import { scriptIndex } from '@open-northland/editor/rules';
import { formatMessage } from '@open-northland/i18n';
import type { RuleId, UnitId } from '@open-northland/map-format';
import { isTypingTarget } from '@open-northland/ui/hotkeys';
import { element, setHidden, setStyleVar } from '@open-northland/ui/parts/dom';
import { nodeBounds } from '@open-northland/world-view/picking';
import { focusedKey, focusKey, KEY_ATTRIBUTE } from '../../controls/control-key.js';
import type { ToastActions } from '../../controls/toast.js';
import { keyboardFocusWithin } from '../../controls/walk.js';
import { type EditorMessages, joinSentences } from '../../i18n/index.js';
import type { PlanMark } from '../../marks/plan-marks.js';
import { createRuleMarks, guardPicks, type RulesMap } from '../../marks/rule-marks.js';
import type { ContentChoices } from '../../reading/choices.js';
import type { ContentNames } from '../../reading/content-names.js';
import { ruleReading } from '../../reading/reading.js';
import { placeWhere } from '../../rule-lines/entries.js';
import { PLAYERS_DETAIL_MIN_PX, PLAYERS_LIST_MIN_PX } from '../../shell/frame/layout.js';
import { focusBack } from '../../shell/map/armed.js';
import type { ShowPlace } from '../../shell/map/show-on-map.js';
import type { PlayerChoices } from '../../units/choices.js';
import { createStartComparison } from './compare/rows.js';
import { createCompareView } from './compare/view.js';
import type { PlayersContext, PlayersMap } from './context.js';
import { createSeatDetail } from './detail.js';
import { COMPARE_KEY, createMapWide, ENDING_KEY } from './map-wide.js';
import { createStartPlacing } from './placing.js';
import { createPlanHost, type PlanHost } from './plan/host.js';
import { createPlanView } from './plan/view.js';
import { removeSeat } from './remove.js';
import { createRoster, type Selection, WHOLE_MAP } from './roster.js';
import { rowKey } from './seat-row.js';
import { START_KEYS } from './start-block.js';
import { teamNotice } from './team-pick.js';
import { travelTarget } from './travel.js';
import { createViewReader, type PlayersView, seatName } from './view.js';
import './players.css';
import type { GoodIconPainter } from '@open-northland/ui/parts/good-slot';

/** The keys that go back from the right column to the list. */
const BACK_KEY = 'Escape';
const OUT_KEY = 'ArrowLeft';
/** The controls whose own arrows walk them, which the left arrow never leaves. */
const ARROW_KEEPERS = '[role="tablist"], [role="listbox"], .on-segmented, table, .editor-stepper';

/** Whether a list of choices or a popover the browser shows is open inside `root`. */
function popoverOpenIn(root: HTMLElement): boolean {
  try {
    return root.querySelector(':popover-open') !== null;
  } catch {
    // A browser without popovers shows none.
    return false;
  }
}
/** The editor's frame while the map waits for a pick. */
const ARMED_FRAME = '[data-armed]';

/** Whether a text field holds another text than it showed when it took the keyboard. */
const typedInto = (field: HTMLElement): boolean =>
  field instanceof HTMLInputElement && field.value !== field.defaultValue;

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
  /** Select unit `id` in Obiekty and bring it into view, leaving the way back here. */
  readonly openUnit: (id: UnitId) => void;
  /** Centre the map on node `(hx, hy)`. */
  readonly centreOn: (hx: number, hy: number) => void;
  /** How far the map's start surroundings reach, in hexes: the comparison shows its radius on them. */
  readonly startsReach: (hexes: number) => void;
  /** Move the view to `place` and ring it, as „Pokaż na mapie” does. */
  readonly showPlace: ShowPlace;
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
  /** Draw what the open plan's tasks do on the map; none to clear. */
  readonly planTasks: (marks: readonly PlanMark[]) => void;
  /** What each landscape object is to „Porównanie startów”. */
  readonly objectMeasure: ObjectMeasure;
  /** The editor's frame, which a popover keeps inside. */
  readonly frame: () => HTMLElement;
  /** Leave the trail `label` in the status bar, whose way back `back` runs inside this stage. */
  readonly trail: (label: string, back: { readonly label: string; readonly run: () => void }) => void;
  /** Open „Przebieg” on `seat`'s plan, `opener` taking the keyboard back as it closes. */
  readonly openFlow: (seat: Seat, opener: HTMLElement) => void;
}

/** The Gracze stage. */
export interface PlayersStage {
  readonly element: HTMLElement;
  /** After an undo or redo of Gracze step `step`: select what it changed and put the keyboard on the
   *  control that shows the change. */
  travelled(step: CatalogueText): void;
  /** Hand the keyboard to the list of players, or to the count of players a map without them asks. */
  openRoster(): void;
  /** Select `seat` with the keyboard on its name, as a player's row of „Teksty reguł” leads here, or on what
   *  it starts with, as the game's refusal of a player without a unit does. */
  openSeat(seat: Seat, at?: 'name' | 'start'): void;
  /** Select `seat` with its start armed for placing, as „Postaw start” of a player without units does. */
  placeStart(seat: Seat): void;
  /** Back from Reguły, where a link led: the keyboard returns to the link. */
  returned(): void;
  /** Open the computer plan of `seat`, the keyboard on the field `path` names, else on its first
   *  field to fill in, else on its way back. */
  openPlan(seat: Seat, path?: readonly (string | number)[]): void;
  /** The view shows another world: an open comparison measures it while the stage shows. */
  worldShown(): void;
  /** The stage shows again: an open comparison measures the map as it stands now. */
  opened(): void;
  /** The stage hides: the comparison lets go of what it measured. */
  left(): void;
  /** The popover or dialog open in the stage, which takes the keys. */
  openPopover(): { close(): void } | undefined;
  readonly planHost: PlanHost;
  dispose(): void;
}

/** The Gracze stage: the list of players, and beside it, never under it, what the list selects.
 *  Selecting scrolls nothing. Every edit is one undo step, and the stage follows the documents the
 *  model holds, an undo included. */
export function createPlayersStage(deps: PlayersStageDeps): PlayersStage {
  const { words, history, model, scope } = deps;
  const own = words.players;
  const read = createViewReader(model, scope, deps.choices, () => deps.map.world().hexes);
  /** The keyboard's place when a link led to another stage, which `returned` gives back. */
  let left: { readonly selected: Selection; readonly key: string } | null = null;
  /** Keep the keyboard's place before a link leads to another stage. */
  const leave = (): void => {
    const key = focusedKey(side);
    left = key === null ? null : { selected, key };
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
    showPlace: deps.showPlace,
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
    openUnit(id) {
      leave();
      deps.openUnit(id);
    },
    openPlan: (seat) => openPlan(seat),
    openCompare: () => openCompare(),
  };

  const root = element('div', 'editor-players');
  // Holds the keyboard where the control it returns to is gone.
  root.tabIndex = -1;
  setStyleVar(root, '--editor-players-list-min', `${PLAYERS_LIST_MIN_PX}px`);
  setStyleVar(root, '--editor-players-detail-min', `${PLAYERS_DETAIL_MIN_PX}px`);
  /** What the list selects, shown in the right column. */
  let selected: Selection = WHOLE_MAP;
  const selectedSeat = (): Seat | null => (selected === WHOLE_MAP ? null : selected);
  /** Select `next` without moving the keyboard; a pick the plan armed on the map ends with its seat. */
  function select(next: Selection): void {
    if (next === selected) return;
    if (placing.armed() === null) deps.map.cancel();
    notices.clear();
    selected = next;
    render();
  }

  const placing = createStartPlacing(ctx, {
    changed: () => render(),
    ended(from, seat) {
      // Once the banner that held it is gone, the keyboard goes back where the map was armed from.
      queueMicrotask(() => {
        if (!showing()) return;
        const row = root.querySelector<HTMLElement>(`[${KEY_ATTRIBUTE}="${rowKey(seat, 'number')}"]`);
        const back = root.querySelector<HTMLElement>(`[${KEY_ATTRIBUTE}="${from ?? START_KEYS.kit}"]`);
        // A control on a tab that shows no more gives way to the player's row.
        focusBack((back?.closest('[hidden]') === null ? back : null) ?? row ?? root);
      });
    },
  });
  const roster = createRoster(ctx, {
    select,
    enter() {
      if (selected === WHOLE_MAP) mapWide.focusIn();
      else detail.focusIn();
    },
    added(seat) {
      revealSeat(seat, rowKey(seat, 'name'));
      // The new player's start waits for a click on the map.
      placing.arm(seat);
    },
  });
  const mapWide = createMapWide({
    ctx,
    openEnding() {
      left = { selected: WHOLE_MAP, key: ENDING_KEY };
      deps.openEnding();
    },
  });

  // „Komputer”: the selected player's plan, on a tab of its detail.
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
    tasks: deps.planTasks,
    trail: deps.trail,
    openTab(tab) {
      detail.openTab(tab);
      render();
    },
    openFlow(opener) {
      const seat = planView.seat();
      if (seat !== null) deps.openFlow(seat, opener);
    },
  });
  const detail = createSeatDetail({
    ctx,
    placing,
    scale: deps.scale,
    frame: deps.frame,
    plan: planView,
    remove(seat) {
      if (placing.armed() === seat) deps.map.cancel();
      removeSeat(ctx, deps.scale(), seat, {
        done: () => removed(seat),
        back: () => focusKey(root, rowKey(seat, 'remove'), root),
      });
    },
    tabOpened() {
      // A start or a place of the plan waits for a click of the tab that armed it.
      deps.map.cancel();
      notices.clear();
      render();
    },
  });
  const side = element('div', 'editor-players__side');
  side.append(detail.element, mapWide.element);
  const columns = element('div', 'editor-players__columns');
  columns.append(roster.element, side);

  // Esc and, from a control that keeps no arrows to itself, the left arrow go back to the list.
  const keyboardInSide = keyboardFocusWithin(side);
  side.addEventListener('keydown', (event) => {
    if (event.defaultPrevented || event.isComposing || !(event.target instanceof HTMLElement)) return;
    if (event.target.closest('dialog') !== null) return;
    const back =
      event.key === BACK_KEY
        ? !isTypingTarget(event.target) || !typedInto(event.target)
        : event.key === OUT_KEY &&
          keyboardInSide(event) &&
          event.target instanceof HTMLButtonElement &&
          event.target.closest(ARROW_KEEPERS) === null;
    // A popover, an open list of choices and an armed map take Esc before the list of players does.
    if (!back || planView.popover() !== null || detail.popover() !== null || popoverOpenIn(side)) return;
    if (root.closest(ARMED_FRAME) !== null) return;
    event.preventDefault();
    roster.focus(selected);
  });

  // „Porównanie startów”: in place of the columns, while it is open.
  const comparison = createStartComparison(scope, deps.objectMeasure, deps.choices);
  const compareView = createCompareView({
    ctx,
    comparison,
    selected: selectedSeat,
    reach: deps.startsReach,
    select(seat, at) {
      selected = seat;
      showStarts(read());
      deps.centreOn(at.hx, at.hy);
      compareView.refresh();
    },
    place(seat) {
      closeCompare();
      revealSeat(seat, START_KEYS.kit);
      placing.arm(seat);
    },
    back: () => {
      closeCompare();
      selected = WHOLE_MAP;
      render();
      focusKey(root, COMPARE_KEY, root);
    },
  });
  /** Whether the stage shows now: another stage's tab hides its panel. */
  const showing = (): boolean => root.isConnected && root.closest('[hidden]') === null;
  let comparing = false;
  root.append(roster.question, columns, compareView.element);

  /** The columns again; a closed comparison lets go of what it measured. */
  function closeCompare(): void {
    if (!comparing) return;
    comparison.release();
    comparing = false;
    deps.startsReach(START_SURROUNDINGS_HEXES);
  }

  function openCompare(): void {
    deps.map.cancel();
    comparing = true;
    render();
    compareView.focusStart();
  }

  /** Select `seat` and hand the keyboard to the control of `key` in its detail, else to its row. */
  function revealSeat(seat: Seat, key: string): void {
    closeCompare();
    selected = seat;
    render();
    if (key === rowKey(seat, 'number') || !detail.reveal(key)) roster.focus(seat);
  }

  function openPlan(seat: Seat, path?: readonly (string | number)[]): void {
    closeCompare();
    if (placing.armed() !== null) deps.map.cancel();
    selected = seat;
    detail.openTab('computer');
    render();
    if (path !== undefined) planView.focusPath(path);
    else planView.focusStart();
  }

  const planHost = createPlanHost({
    detail,
    side,
    openPlan,
    select(seat) {
      closeCompare();
      if (placing.armed() !== null) deps.map.cancel();
      selected = seat;
      render();
    },
    popover: () => planView.popover() !== null || detail.popover() !== null,
    selected: selectedSeat,
  });

  /** After `seat` went: the keyboard goes to the next player's row, else the one before, else to the
   *  question that asks for players. */
  function removed(seat: Seat): void {
    const seats = read().script.seats.map((entry) => entry.seat);
    const next = seats.find((each) => each > seat) ?? seats.filter((each) => each < seat).at(-1);
    selected = next ?? WHOLE_MAP;
    render();
    if (next === undefined) roster.focusQuestion();
    else roster.focus(next);
  }

  /** Whether the stage shows, and whether a document changed while neither it nor „Przebieg”, whose
   *  pane holds the detail away from the stage, showed: such a stage draws when it opens, not on every
   *  edit of another stage. */
  let shown = false;
  let behind = false;
  const seen = (): boolean => shown || !root.contains(detail.element);

  /** Draw the stage, then tell „Przebieg”, whose pane may hold the detail. */
  function render(): void {
    behind = false;
    draw();
    planHost.drawn();
  }
  function draw(): void {
    const view = read();
    const empty = view.script.seats.length === 0;
    if (selected !== WHOLE_MAP && !view.script.seats.some((entry) => entry.seat === selected))
      selected = WHOLE_MAP;
    setHidden(roster.question, comparing || !empty);
    setHidden(columns, comparing || empty);
    setHidden(compareView.element, !comparing);
    showStarts(view);
    if (comparing) {
      // Hidden behind another stage, the comparison measures again once the stage shows.
      if (showing()) compareView.refresh();
      return;
    }
    roster.show(view, selected, placing.armed(), mapWide.warned(view));
    const entry = view.script.seats.find((row) => row.seat === selected);
    setHidden(detail.element, entry === undefined);
    setHidden(mapWide.element, entry !== undefined);
    if (entry === undefined) {
      planView.hide();
      mapWide.show(view);
    } else detail.show(view, entry);
  }

  /** Each player's start on the map, the selected one ringed with its ground. */
  function showStarts(view: PlayersView): void {
    deps.map.starts(
      [...view.starts].flatMap(([seat, { headquarters: start }]) => {
        const entry = view.script.seats.find((row) => row.seat === seat);
        if (entry === undefined) return [];
        const closed = entry.control === 'none';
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
    if (!seen()) {
      behind = true;
      return;
    }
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
      const target = travelTarget(step, seats, selectedSeat());
      if (target === null) return;
      if (target.at === 'plan') {
        openPlan(target.seat);
        planView.focus(target.key);
        return;
      }
      closeCompare();
      if (target.at === 'list') {
        render();
        if (seats.size === 0) roster.focusQuestion();
        else roster.focus(selected);
      } else if (target.at === 'seat') {
        revealSeat(target.seat, target.key);
        // A start's step brings its headquarters into view, where the map shows what changed.
        const start = target.key.startsWith('start.') ? read().starts.get(target.seat) : undefined;
        if (start !== undefined) deps.reveal(start.headquarters.hx, start.headquarters.hy);
      } else {
        selected = WHOLE_MAP;
        render();
        mapWide.reveal(target);
      }
    },
    openRoster() {
      closeCompare();
      render();
      if (read().script.seats.length === 0) roster.focusQuestion();
      else roster.focus(selected);
    },
    openSeat(seat, at = 'name') {
      revealSeat(seat, at === 'name' ? rowKey(seat, 'name') : START_KEYS.kit);
    },
    placeStart(seat) {
      stage.openSeat(seat, 'start');
      placing.arm(seat);
    },
    returned() {
      if (left === null) return;
      closeCompare();
      selected = left.selected;
      render();
      focusKey(root, left.key, root);
      left = null;
    },
    openPlan,
    worldShown() {
      if (comparing && showing()) compareView.refresh();
    },
    opened() {
      shown = true;
      if (behind) render();
      else if (comparing) compareView.refresh();
    },
    left() {
      shown = false;
      planView.closeMenu();
      comparison.release();
    },
    openPopover: () => planView.popover() ?? detail.popover() ?? undefined,
    planHost,
    dispose() {
      unlisten();
      comparison.release();
      planView.dispose();
      detail.dispose();
    },
  };
  return stage;
}
