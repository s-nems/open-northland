import type { RuleId, Seat } from '@open-northland/data/map-format';
import type { History } from '@open-northland/editor/history';
import type { CatalogueText, MapModel } from '@open-northland/editor/model';
import { commitPlayersEdit, commitSeatDeletion, KITS } from '@open-northland/editor/players';
import { readEnding, scriptIndex } from '@open-northland/editor/rules';
import type { GoodIconPainter } from '../../../../hud/dom/good-art.js';
import { button, element, setHidden, write } from '../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../i18n/index.js';
import { focusBack } from '../../shell/armed.js';
import { focusedKey, focusKey, KEY_ATTRIBUTE } from '../../shell/control-key.js';
import { createTabRow } from '../../shell/tab-row.js';
import type { ToastActions } from '../../shell/toast.js';
import type { PlayerChoices } from './choices.js';
import type { PlayersContext, PlayersMap } from './context.js';
import { createStartPlacing } from './placing.js';
import { createRoomTab } from './room.js';
import { createRosterTab } from './roster.js';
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
}

/** The Gracze stage. */
export interface PlayersStage {
  readonly element: HTMLElement;
  /** After an undo or redo of Gracze step `step`: open the tab it changed and put the keyboard on the
   *  control that shows the change. */
  travelled(step: CatalogueText): void;
  /** Open the roster on the name of `seat`, as a player's row of „Teksty reguł” leads here. */
  openSeat(seat: Seat): void;
  /** Back from Reguły, where a link led: the keyboard returns to the link. */
  returned(): void;
  dispose(): void;
}

/**
 * The Gracze stage (UI.md "Gracze"): the line „Jak kończy się gra” with the way to Reguły, then the tabs
 * „Gracze i starty”, „Drużyny i stosunki” and „Ustawienia pokoju”. Every edit is one undo step through
 * the players model, and the stage follows the documents the model holds, an undo included.
 */
export function createPlayersStage(deps: PlayersStageDeps): PlayersStage {
  const { words, history, model } = deps;
  const own = words.players;
  const read = createViewReader(model, deps.choices, () => deps.map.world().hexes);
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
    choices: deps.choices,
    rules: scriptIndex(model.main),
    read,
    commit(edit, at) {
      const before = read();
      commitPlayersEdit(model, history, edit);
      notices.clear();
      if (at !== undefined) ctx.tell(at, teamNotice(own, before, read()));
    },
    deleteSeat(deletion) {
      commitSeatDeletion(model, history, deletion);
      notices.clear();
    },
    tell(at, text) {
      if (text === '') return;
      const held = notices.get(at);
      notices.set(at, held === undefined ? text : `${held} ${text}`);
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
  const panels: Record<PlayersTab, HTMLElement> = {
    roster: roster.element,
    teams: teams.element,
    room: room.element,
  };
  const body = element('div', 'editor-stage__body editor-players__scroll');
  body.append(...Object.values(panels));
  root.append(ending, tabs.element, body);

  function render(): void {
    const view = read();
    const reading = readEnding(view.meta, view.script);
    const choice =
      reading.choice === 'eliminate' && view.kind === 'scenario'
        ? own.ending.choices.eliminateScenario
        : own.ending.choices[reading.choice];
    const shown = reading.waiting ? formatMessage(own.ending.waiting, { choice }) : choice;
    write(endingChoice, shown);
    tabs.update(tab, { roster: null, teams: null, room: null });
    for (const id of PLAYERS_TABS) setHidden(panels[id], id !== tab);
    showStarts(view);
    if (tab === 'roster') roster.show(view);
    else if (tab === 'teams') teams.show(view);
    else room.show(view);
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

  return {
    element: root,
    travelled(step) {
      const seats = new Set(read().script.seats.map((entry) => entry.seat));
      const target = travelTarget(step, seats, tab);
      if (target === null) return;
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
    openSeat(seat) {
      tab = 'roster';
      render();
      roster.reveal(seat, { row: 'name' });
    },
    returned() {
      if (left === null) return;
      tab = left.tab;
      render();
      focusKey(root, left.key, root);
      left = null;
    },
    dispose: unlisten,
  };
}
