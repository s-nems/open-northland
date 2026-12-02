import type { Seat } from '@open-northland/data';
import {
  emptyPlanFields,
  hiddenInMenu,
  planOf,
  playerStep,
  reopenedControl,
  scriptEdit,
  seatControl,
  setHiddenInMenu,
  setNeverDies,
} from '@open-northland/editor/players';
import { LOBBY_HIDDEN_KEY, type ScriptDocument, SEAT_LINE_KEYS } from '@open-northland/map-format';
import { GLYPH } from '../../../hud/dom/icons.js';
import { button, element, setHidden, setStyleVar, setTip, write } from '../../../hud/dom/parts/dom.js';
import { createSwitch } from '../../../hud/dom/parts/switch.js';
import { joinSentences } from '../../../i18n/editor/index.js';
import { countText, formatMessage } from '../../../i18n/index.js';
import { KEY_ATTRIBUTE } from '../../shell/control-key.js';
import { noteLine } from '../../shell/note.js';
import { seatChipOf, seatNaming, seatText } from '../../shell/seat-ink.js';
import { createTabRow } from '../../shell/tab-row.js';
import { countedLabel } from '../../units/list.js';
import { buildingName, controlName } from '../../units/names.js';
import { createOffersBlock } from '../../units/offers.js';
import { createBansBlock } from './bans.js';
import { type PlayersContext, switchRow } from './context.js';
import { createIdentity } from './identity.js';
import { createPapersBlock } from './papers.js';
import type { StartPlacing } from './placing.js';
import { PLAN_TABS, type PlanTab } from './plan/view.js';
import { rowKey } from './seat-row.js';
import { createStartBlock } from './start-block.js';
import type { PlayersView } from './view.js';

type SeatEntry = ScriptDocument['seats'][number];

/** The key of the button that opens a closed player. */
const OPEN_KEY = 'detail.open';
/** The keys of the two switches of how the game treats the player. */
export const FLAG_KEYS = { neverDies: 'detail.neverDies', hideInMenu: 'detail.hideInMenu' } as const;
/** The parts of a player's detail, a tab each: the last three are its computer's plan. */
const DETAIL_TABS = ['seat', 'start', ...PLAN_TABS] as const;
export type DetailTab = (typeof DETAIL_TABS)[number];
/** The tabs of the plan's lines, which only a seat the computer runs has. */
const LINE_TABS: ReadonlySet<DetailTab> = new Set(['conditions', 'tasks']);
const isPlanTab = (tab: DetailTab): tab is PlanTab => PLAN_TABS.some((each) => each === tab);
/** The plan tab that holds the field of the plan at `path`. */
const tabOfField = ([list]: readonly (string | number)[]): PlanTab =>
  list === 'conditions' || list === 'tasks' ? list : 'computer';
/** The controls a seat runs as a computer, for which the plan is offered. */
const COMPUTER_CONTROLS: ReadonlySet<string> = new Set(['computer', 'mapAi']);

/** The plan of a player's computer, as the detail shows it on its three tabs. */
export interface DetailPlan {
  readonly panes: Readonly<Record<PlanTab, HTMLElement>>;
  /** Show `seat`'s plan with tab `tab` open, drawn from the documents in place. */
  show(seat: Seat, tab: PlanTab): void;
  /** Draw the shown plan again. */
  refresh(): void;
  /** The plan shows no more: its popover closes and its places leave the map. */
  hide(): void;
}

export interface SeatDetailDeps {
  readonly ctx: PlayersContext;
  readonly placing: StartPlacing;
  readonly scale: () => number;
  /** The editor's frame, which a popover keeps inside. */
  readonly frame: () => HTMLElement;
  readonly plan: DetailPlan;
  /** Delete the player, asking first where it holds anything. */
  readonly remove: (seat: Seat) => void;
  /** The author opened another tab. */
  readonly tabOpened: () => void;
}

/** The selected player's detail. */
export interface SeatDetail {
  readonly element: HTMLElement;
  /** Show `entry`'s detail on the open tab, at the place the author last scrolled that tab to. */
  show(view: PlayersView, entry: SeatEntry): void;
  /** Open `tab`; the detail shows it at the next `show`. */
  openTab(tab: DetailTab): void;
  /** Open the tab that holds the control of `key` and hand it the keyboard; whether there is one. */
  reveal(key: string): boolean;
  /** Hand the keyboard to the open tab's first control. */
  focusIn(): void;
  /** The popover open in the detail, which takes the keys. */
  popover(): { close(): void } | null;
  dispose(): void;
}

/**
 * The detail of the selected player, in its own column: its number and name with the button that
 * deletes it, for a closed player the line that says so with „Otwórz gracza”, then three tabs. „Gracz”
 * is who it is, how the game treats it, what the map forbids it and the trade offers of its buildings;
 * „Start” is where it starts and with what, its papers, and the copy of its start to the others;
 * „Komputer”, „Warunki” and „Zadania” are its computer's plan: what the computer does, the conditions
 * it tests and its tasks, the last two with their counts and only for a player the computer runs. Each
 * tab of each player keeps the place it was scrolled to.
 */
export function createSeatDetail(deps: SeatDetailDeps): SeatDetail {
  const { ctx, placing } = deps;
  const own = ctx.words.players.detail;
  const planWords = ctx.words.players.plan;
  const root = element('section', 'editor-players__detail');
  let shown: SeatEntry | null = null;
  let tab: DetailTab = 'seat';

  const head = element('header', 'editor-players__detailhead');
  const badge = element('span', 'editor-players__badge');
  const heading = element('h3', 'on-section editor-players__heading');
  const remove = button('editor-players__remove', GLYPH.bin);
  remove.addEventListener('click', () => {
    if (shown !== null) deps.remove(shown.seat);
  });
  head.append(badge, heading, remove);

  const closed = element('div', 'editor-players__closed');
  const closedText = element('p', '');
  const open = button('on-button');
  open.setAttribute(KEY_ATTRIBUTE, OPEN_KEY);
  closed.append(closedText, open);

  const tabs = createTabRow(DETAIL_TABS, own.tabs, own.tabsLabel, (next) => {
    tab = next;
    deps.tabOpened();
  });
  const body = element('div', 'editor-stage__body editor-players__detailbody');
  /** Where each tab of each player was scrolled to, this session. */
  const scrolled = new Map<string, number>();
  let place: string | null = null;
  body.addEventListener('scroll', () => {
    if (place !== null) scrolled.set(place, body.scrollTop);
  });

  const identity = createIdentity(ctx, deps.frame, {
    plan(seat) {
      tab = 'computer';
      ctx.openPlan(seat);
    },
  });
  open.addEventListener('click', () => {
    if (shown === null) return;
    const { seat } = shown;
    identity.reopen(seat);
    // The line and its button go with the closed state: the keyboard moves to the control it set.
    reveal(rowKey(seat, 'control'));
  });
  /** A switch of „W grze”: what it does and its script key in its tooltip; the line under its name stays
   *  for a warning. */
  const flag = (key: string, label: string, scriptKey: string, change: (seat: Seat, on: boolean) => void) => {
    const toggle = createSwitch(label, '', (on) => {
      if (shown !== null) change(shown.seat, on);
    });
    toggle.element.setAttribute(KEY_ATTRIBUTE, key);
    const line = switchRow(label, '', toggle.element);
    const explain = (does: string): void => {
      const tip = joinSentences(ctx.words.shell, [does, formatMessage(own.flags.key, { key: scriptKey })]);
      setTip(line.row, tip);
      setTip(toggle.element, tip);
    };
    return { ...line, toggle, explain };
  };
  const neverDies = flag(FLAG_KEYS.neverDies, own.flags.neverDies, SEAT_LINE_KEYS.neverDies, (seat, on) => {
    const script = ctx.scope.script;
    ctx.commit(scriptEdit(playerStep('neverDies', { seat }), script, setNeverDies(script, seat, on)));
  });
  const hidden = flag(FLAG_KEYS.hideInMenu, own.flags.hidden, LOBBY_HIDDEN_KEY, (seat, on) => {
    const script = ctx.scope.script;
    ctx.commit(scriptEdit(playerStep('hideInMenu', { seat }), script, setHiddenInMenu(script, seat, on)));
  });
  neverDies.explain(own.flags.neverDiesNote);
  const flags = element('section', 'editor-players__block');
  flags.append(countedLabel(own.flags.title), neverDies.row, hidden.row);
  const bans = createBansBlock(ctx);
  const offers = createOffersBlock({
    words: ctx.words,
    script: () => ctx.scope.script,
    commit: (seat, next) => ctx.commit(scriptEdit(playerStep('offer', { seat }), ctx.scope.script, next)),
    goods: ctx.choices.goods,
    goodIcons: ctx.goodIcons,
    buildingName: (building) => buildingName(ctx, building),
    trades: (building) => !ctx.choices.isVehicleHouse(building.house, building.level),
    controlName: (control) => controlName(ctx, control),
    tell: ctx.tell,
    told: ctx.told,
  });
  const start = createStartBlock(ctx, placing, deps.scale);
  const papers = createPapersBlock(ctx);
  const noPlan = noteLine('');

  const panes: Readonly<Record<DetailTab, HTMLElement>> = {
    seat: element('div', 'editor-players__pane'),
    start: element('div', 'editor-players__pane'),
    computer: element('div', 'editor-players__pane'),
    conditions: element('div', 'editor-players__pane'),
    tasks: element('div', 'editor-players__pane'),
  };
  panes.seat.append(identity.element, flags, bans.element, offers.element);
  panes.start.append(start.element, papers.element, start.copy);
  panes.computer.append(noPlan);
  for (const id of PLAN_TABS) panes[id].append(deps.plan.panes[id]);
  for (const id of DETAIL_TABS) panes[id].setAttribute('role', 'tabpanel');
  body.append(...DETAIL_TABS.map((id) => panes[id]));
  root.append(head, closed, tabs.element, body);

  /** The seat and the tab the plan shows now. */
  let planAt: { readonly seat: Seat; readonly tab: PlanTab } | null = null;

  function show(view: PlayersView, entry: SeatEntry): void {
    shown = entry;
    const { seat } = entry;
    const chip = seatChipOf(entry.color);
    setStyleVar(badge, '--editor-seat-fill', chip.fill);
    setStyleVar(badge, '--editor-seat-ink', chip.ink);
    write(badge, String(seat));
    write(heading, seatText(ctx.words.shell, seat, seatNaming(view, seat), 'start'));
    remove.setAttribute(KEY_ATTRIBUTE, rowKey(seat, 'remove'));
    const removeLabel = formatMessage(ctx.words.players.remove.label, { seat });
    remove.setAttribute('aria-label', removeLabel);
    setTip(remove, removeLabel);

    const isClosed = entry.control === 'none';
    setHidden(closed, !isClosed);
    if (isClosed) {
      const count = view.holdings.get(seat)?.units ?? 0;
      const holds =
        count === 0
          ? ''
          : formatMessage(own.closed.holds, {
              objects: countText(ctx.words.players.objects, count),
            });
      write(closedText, joinSentences(ctx.words.shell, [own.closed.text, holds]));
      const control = controlName(ctx, reopenedControl(view.script, seat, identity.reopensAs(seat)));
      write(open, formatMessage(own.closed.open, { control }));
    }

    const offered = COMPUTER_CONTROLS.has(seatControl(view.script, entry));
    const plan = planOf(view.script, seat);
    // A player nobody's computer runs has no lines to show: „Komputer” says why.
    if (!offered && LINE_TABS.has(tab)) tab = 'computer';
    tabs.update(
      tab,
      {
        seat: null,
        start: null,
        computer: null,
        conditions: plan?.conditions.length ?? 0,
        tasks: plan?.tasks.length ?? 0,
      },
      {
        hidden: offered ? new Set() : LINE_TABS,
        warned: new Set(plan === undefined || !offered ? [] : emptyPlanFields(plan).map(tabOfField)),
      },
    );
    for (const id of DETAIL_TABS) setHidden(panes[id], id !== tab);

    identity.show(view, entry);
    const dies = entry.neverDies === true;
    neverDies.toggle.update(dies, true);
    // Nobody picks a scenario's players in a lobby, so there is no list to hide one from.
    const scenario = view.kind === 'scenario';
    const tabled = view.script.lobby !== undefined;
    hidden.toggle.update(hiddenInMenu(view.script, seat), !scenario && tabled);
    hidden.explain(scenario ? own.flags.hiddenScenario : own.flags.hiddenNote);
    // Without the lobby table there is no list to hide a player from, which the author reads here.
    write(hidden.note, !scenario && !tabled ? own.flags.hiddenNoLobby : '');
    bans.show(view, entry);
    offers.show(view.script, { seat: entry });
    start.show(view, entry);
    papers.show(view, entry);

    setHidden(noPlan, offered);
    setHidden(deps.plan.panes.computer, !offered);
    if (!offered)
      write(
        noPlan,
        plan === undefined
          ? planWords.notOffered
          : joinSentences(ctx.words.shell, [
              planWords.notOffered,
              formatMessage(planWords.keptPlan, {
                conditions: plan.conditions.length,
                tasks: plan.tasks.length,
              }),
            ]),
      );
    if (!offered || !isPlanTab(tab)) {
      if (planAt !== null) deps.plan.hide();
      planAt = null;
    } else if (planAt?.seat === seat && planAt.tab === tab) deps.plan.refresh();
    else {
      planAt = { seat, tab };
      deps.plan.show(seat, tab);
    }

    const next = `${seat}:${tab}`;
    if (next !== place) {
      place = null;
      body.scrollTop = scrolled.get(next) ?? 0;
      place = next;
    }
  }

  function reveal(key: string): boolean {
    const control = root.querySelector<HTMLElement>(`[${KEY_ATTRIBUTE}="${CSS.escape(key)}"]`);
    if (control === null) return false;
    const pane = DETAIL_TABS.find((id) => panes[id].contains(control));
    if (pane !== undefined && pane !== tab) {
      tab = pane;
      deps.tabOpened();
    }
    control.focus({ preventScroll: true });
    control.scrollIntoView({ block: 'nearest' });
    return true;
  }

  return {
    element: root,
    show,
    openTab(next) {
      tab = next;
    },
    reveal,
    popover: () => identity.popover(),
    dispose: () => identity.dispose(),
    focusIn() {
      const first = [
        ...panes[tab].querySelectorAll<HTMLElement>('input:not([disabled]), button:not([disabled])'),
      ].find((control) => control.closest('[hidden]') === null);
      (first ?? tabs.element.querySelector<HTMLElement>('[aria-selected="true"]') ?? root).focus();
    },
  };
}
