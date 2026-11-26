import type { RuleId, Seat } from '@open-northland/data/map-format';
import type { History } from '@open-northland/editor/history';
import type { MapModel, StageId } from '@open-northland/editor/model';
import { commitPlayersEdit } from '@open-northland/editor/players';
import { readEnding } from '@open-northland/editor/rules';
import { button, element, setHidden, write } from '../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../i18n/index.js';
import { focusedKey, focusKey } from '../../shell/control-key.js';
import { notBuiltCard } from '../../shell/panels.js';
import { createTabRow } from '../../shell/tab-row.js';
import type { ToastAction } from '../../shell/toast.js';
import type { PlayerChoices } from './choices.js';
import type { PlayersContext } from './context.js';
import { createRoomTab } from './room.js';
import { createRosterTab } from './roster.js';
import { createTeamsTab } from './teams.js';
import { travelTarget } from './travel.js';
import { createViewReader, type PlayersView } from './view.js';
import './players.css';

const PLAYERS_TABS = ['roster', 'teams', 'room'] as const;
type PlayersTab = (typeof PLAYERS_TABS)[number];

export interface PlayersStageDeps {
  readonly words: EditorMessages;
  /** The open map; null while the editor reads no documents of a map it opens. */
  readonly model: MapModel | null;
  readonly history: History;
  readonly choices: PlayerChoices;
  readonly toast: (text: string, action?: ToastAction) => void;
  /** Open another stage of the editor. */
  readonly openStage: (stage: StageId) => void;
  /** Open rule `rule` in Reguły, leaving the way back here. */
  readonly openRule: (rule: RuleId) => void;
  /** Centre the map on node `(hx, hy)`. */
  readonly centreOn: (hx: number, hy: number) => void;
  /** Undo the last step, as Ctrl + Z does. */
  readonly undo: () => void;
}

/** The Gracze stage. */
export interface PlayersStage {
  readonly element: HTMLElement;
  /** After an undo or redo of a Gracze step: open the tab it changed and put the keyboard on the
   *  control that shows the change. */
  travelled(): void;
  /** Open the roster on the name of `seat`, as a player's row of „Teksty reguł” leads here. */
  openSeat(seat: Seat): void;
  /** Back from a rule a link led to: the keyboard returns to the link. */
  returned(): void;
  dispose(): void;
}

/**
 * The Gracze stage (UI.md "Gracze"): the line „Jak kończy się gra” with the way to Reguły, then the tabs
 * „Gracze i starty”, „Drużyny i stosunki” and „Ustawienia pokoju”. Every edit is one undo step through
 * the players model, and the stage follows the documents the model holds, an undo included. A map the
 * editor reads no documents of yet says so.
 */
export function createPlayersStage(deps: PlayersStageDeps): PlayersStage {
  const { words, model } = deps;
  if (model === null) {
    const body = element('div', 'editor-stage__body');
    body.append(notBuiltCard(words.shell.notBuiltTitle, words.players.unavailable).card);
    return { element: body, travelled: () => {}, openSeat: () => {}, returned: () => {}, dispose: () => {} };
  }
  return createPlayersWorkspace(deps, model);
}

function createPlayersWorkspace(deps: PlayersStageDeps, model: MapModel): PlayersStage {
  const { words, history } = deps;
  const own = words.players;
  const read = createViewReader(model, deps.choices);
  /** The keyboard's place when a link led to another stage, which `returned` gives back. */
  let left: { readonly tab: PlayersTab; readonly key: string } | null = null;
  const ctx: PlayersContext = {
    words,
    model,
    choices: deps.choices,
    read,
    commit: (edit) => commitPlayersEdit(model, history, edit),
    undo: deps.undo,
    toast: deps.toast,
    centreOn: deps.centreOn,
    openRule(rule) {
      const key = focusedKey(panels[tab]);
      left = key === null ? null : { tab, key };
      deps.openRule(rule);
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
  toRules.addEventListener('click', () => deps.openStage('rules'));
  ending.append(endingText, toRules);
  let tab: PlayersTab = 'roster';
  const tabs = createTabRow(PLAYERS_TABS, own.tabs, own.tabsLabel, (next) => {
    tab = next;
    render();
  });
  const roster = createRosterTab(ctx);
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

  /** The main map as last drawn, which an undo is compared with. */
  let drawn: PlayersView = read();

  function render(): void {
    const view = read();
    drawn = view;
    const reading = readEnding(view.meta, view.script);
    const choice =
      reading.choice === 'eliminate' && view.kind === 'scenario'
        ? own.ending.choices.eliminateScenario
        : own.ending.choices[reading.choice];
    const shown = reading.waiting ? formatMessage(own.ending.waiting, { choice }) : choice;
    write(endingChoice, shown);
    tabs.update(tab, { roster: null, teams: null, room: null });
    for (const id of PLAYERS_TABS) setHidden(panels[id], id !== tab);
    if (tab === 'roster') roster.show(view);
    else if (tab === 'teams') teams.show(view);
    else room.show(view);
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
    travelled() {
      const target = travelTarget(drawn, read());
      if (target === null) return;
      tab = target.tab;
      render();
      if (target.tab === 'roster') {
        if ('add' in target) roster.focusFirst();
        else roster.reveal(target.seat, 'row' in target ? { row: target.row } : { key: target.key });
      } else if (target.tab === 'teams') teams.reveal('team' in target ? { team: target.team } : target);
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
      focusKey(panels[tab], left.key, root);
      left = null;
    },
    dispose: unlisten,
  };
}
