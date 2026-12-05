import type { Seat } from '@open-northland/data';
import {
  emptyPlanFields,
  type PlanStep,
  planEdit,
  planOf,
  setSoldiersPost,
} from '@open-northland/editor/players';
import { conditionNames, GAP } from '@open-northland/editor/rules';
import {
  type ComputerSeat,
  computerReferences,
  conditionRef,
  type Place,
  type ScriptDocument,
} from '@open-northland/map-format';
import { button, element, setHidden, write } from '../../../../hud/dom/parts/dom.js';
import { createSwitch } from '../../../../hud/dom/parts/switch.js';
import { bcp47Tag, countText, formatMessage, messages } from '../../../../i18n/index.js';
import { nodeBounds } from '../../../../view/picking.js';
import { type PlanMark, planMarks } from '../../../marks/plan-marks.js';
import { type GuardedMap, mapPlaceOf, type RuleMarks } from '../../../marks/rule-marks.js';
import type { ContentChoices } from '../../../reading/choices.js';
import type { RuleReading } from '../../../reading/reading.js';
import { placeWhere } from '../../../rule-lines/entries.js';
import type { PlayersContext } from '../context.js';
import { createPlanFocus } from './focus.js';
import { createPlanLinks } from './links.js';
import { ADD_KEYS, createPlanLists } from './lists.js';
import { type ShownPlan, shownPlan } from './shown.js';
import { createPlanSlots } from './slots/slots.js';
import { createSwitches, SWITCH_CONTROL_KEYS } from './switches.js';
import './plan.css';

/** The plan's parts, a tab of the player's detail each: what the computer does, its named conditions
 *  and its tasks. */
export const PLAN_TABS = ['computer', 'conditions', 'tasks'] as const;
export type PlanTab = (typeof PLAN_TABS)[number];
const UNFILLED_KEY = 'plan.unfilled';

export interface PlanViewDeps {
  readonly ctx: PlayersContext;
  readonly reading: RuleReading;
  readonly choices: ContentChoices;
  readonly frame: () => HTMLElement;
  readonly scale: () => number;
  readonly map: GuardedMap;
  readonly marks: RuleMarks;
  /** Draw what the plan's tasks do on the map; none to clear. */
  readonly tasks: (marks: readonly PlanMark[]) => void;
  /** Leave the trail `label` in the status bar, whose way back `back` runs here. */
  readonly trail: (label: string, back: { readonly label: string; readonly run: () => void }) => void;
  /** Open tab `tab` of the player's detail and show the plan on it. */
  readonly openTab: (tab: PlanTab) => void;
  /** Open „Przebieg” on the shown seat's plan, `opener` taking the keyboard back. */
  readonly openFlow: (opener: HTMLElement) => void;
}

/** The plan of one computer-run seat, shown on three tabs of its detail. */
export interface PlanView extends Pick<ShownPlan, 'seat'> {
  readonly panes: Readonly<Record<PlanTab, HTMLElement>>;
  /** Show `seat`'s plan with tab `tab` open, drawn anew from the documents in place. */
  show(seat: Seat, tab: PlanTab): void;
  /** Draw the shown plan again from the documents in place, keeping the keyboard where it is. */
  refresh(): void;
  /** Put the keyboard on control `key` of the plan, a line's own or the form's, else on the add button
   *  of the list a line of `key` stood in; the tab that holds it opens. */
  focus(key: string): void;
  /** Put the keyboard on the plan's first field to fill in, else on its first switch. */
  focusStart(): void;
  /** Put the keyboard on the field `path` of the plan names, as a use or a refusal names it. */
  focusPath(path: readonly (string | number)[]): void;
  /** The popover or dialog open in the plan, which takes the keys. */
  popover(): { close(): void } | null;
  /** The plan shows no more: its popover closes and its places leave the map. */
  hide(): void;
  dispose(): void;
}

/** The plan of a seat's computer on the tabs „Komputer”, „Warunki” and „Zadania”. A condition and a
 *  task are each a line of the Rules stage's line list; every edit is one undo step of the Gracze
 *  stage. */
export function createPlanView(deps: PlanViewDeps): PlanView {
  const { ctx, reading } = deps;
  const { words } = ctx;
  const own = words.players.plan;
  const tag = bcp47Tag();
  const pane = (part: PlanTab): HTMLElement => {
    const section = element('section', 'editor-plan');
    section.dataset.part = part;
    section.tabIndex = -1;
    return section;
  };
  const panes = { computer: pane('computer'), conditions: pane('conditions'), tasks: pane('tasks') };
  let open: PlanTab = 'computer';
  const openPane = (): HTMLElement => panes[open];
  /** The first node of the plan `selector` finds, on any tab. */
  const find = (selector: string): HTMLElement | null => {
    for (const tab of PLAN_TABS) {
      const found = panes[tab].querySelector<HTMLElement>(selector);
      if (found !== null) return found;
    }
    return null;
  };
  /** Open the tab that holds `node`. */
  const reveal = (node: HTMLElement): void => {
    const tab = PLAN_TABS.find((each) => panes[each].contains(node));
    if (tab !== undefined && tab !== open) deps.openTab(tab);
  };
  const focus = createPlanFocus({ find, reveal });
  let seat: Seat | null = null;
  /** Whether the shown seat held a plan when it was shown: a plan an edit makes blank again goes, for
   *  a seat that held none. */
  let heldWhenShown = true;
  let originals = false;

  const shown = shownPlan(ctx, reading, () => seat);
  const { plan } = shown;
  /** Put `next` in place as the shown seat's plan, then draw it at once, so the keyboard lands on the
   *  control drawn anew. A change of a row that gave conditions other numbers says which, with
   *  „Cofnij”. */
  const commit = (next: ComputerSeat, step: PlanStep, at?: number, made?: ScriptDocument): void => {
    const before = plan();
    ctx.commit(planEdit(ctx.scope.script, next, step, at, made, heldWhenShown));
    refresh();
    if (step === 'condition') sayRenumbered(before, next);
  };
  /** Each condition without a name whose number a change of a row moved, in the words before and
   *  after it, said in a toast with „Cofnij”. */
  function sayRenumbered(before: ComputerSeat, after: ComputerSeat): void {
    const was = conditionNames(before, reading.context);
    const now = conditionNames(after, reading.context);
    const changes = after.conditions.flatMap((row, at) => {
      const old = before.conditions[at];
      const from = old === undefined ? undefined : conditionRef(old);
      const to = conditionRef(row);
      if (from === undefined || from === to || row.label !== undefined) return [];
      return [formatMessage(own.renumbered.each, { from: was(from) ?? GAP, to: now(to) ?? GAP })];
    });
    if (changes.length === 0) return;
    ctx.toast(
      formatMessage(own.renumbered.line, { changes: changes.join(words.rules.vocabulary.values.list) }),
      {
        label: words.shell.undo,
        run: () => ctx.undo(),
      },
    );
  }

  /** „Oryginalne nazwy” under each list: one choice, a switch on each of the two tabs. */
  const originalsSwitches: ReturnType<typeof createSwitch>[] = [];
  const showOriginals = (): void => {
    for (const toggle of originalsSwitches) toggle.update(originals, true);
    for (const tab of PLAN_TABS) panes[tab].dataset.originals = String(originals);
  };
  const originalsRow = (): HTMLElement => {
    const label = element('label', 'editor-plan__originals');
    const text = element('span', '');
    write(text, own.originals);
    const toggle = createSwitch(own.originals, own.originalsTip, (on) => {
      originals = on;
      showOriginals();
    });
    originalsSwitches.push(toggle);
    label.append(text, toggle.element);
    return label;
  };

  const unfilled = element('p', 'editor-plan__unfilled');
  const unfilledText = element('span', '');
  const unfilledGo = button('editor-link');
  write(unfilledGo, own.unfilledGo);
  unfilledGo.dataset.focus = UNFILLED_KEY;
  unfilledGo.addEventListener('click', () => {
    const [first] = emptyPlanFields(plan());
    if (first !== undefined) focus.path(first);
  });
  unfilled.append(unfilledText, ' ', unfilledGo);
  const blank = element('p', 'editor-note editor-plan__blank');
  write(blank, formatMessage(own.blank, { mapAi: messages().mainMenu.lobby.vacantMapAi }));

  // ---------- the slots and the lines ----------
  const slots = createPlanSlots({
    words,
    scope: ctx.scope,
    reading,
    index: ctx.rules,
    choices: deps.choices,
    frame: deps.frame,
    area: openPane,
    scale: deps.scale,
    shown: shown,
    commit: (next, step, at, made) => commit(next, step, at, made),
    toast: (text) => ctx.toast(text),
    map: deps.map,
    marks: deps.marks,
    nodes: nodeBounds(ctx.scope.terrain),
  });
  const links = createPlanLinks({
    ctx,
    reading,
    scale: deps.scale,
    trail: deps.trail,
    shown: shown,
    focus,
    area: openPane,
  });
  const lists = createPlanLists({
    ctx,
    reading,
    openFlow: deps.openFlow,
    choices: deps.choices,
    marks: deps.marks,
    scale: deps.scale,
    shown: shown,
    commit,
    slots,
    links: links.links,
    focus,
    area: openPane,
    frame: deps.frame,
  });
  panes.conditions.append(...lists.conditions, originalsRow());
  panes.tasks.append(...lists.tasks, originalsRow());

  const placeName = (place: Place): string => placeWhere(place, { reading, words: words.rules });
  const switches = createSwitches({
    ctx,
    plan,
    commit: (next, at) => commit(next, at),
    where: placeName,
    showPlace: (place) => deps.map.showPlace(mapPlaceOf(place, nodeBounds(ctx.scope.terrain))),
    pickPost: (backTo) =>
      slots.pickPlace(
        'area',
        own.switches.post,
        own.switches.post,
        (id, script) =>
          commit(setSoldiersPost(plan(), id as ComputerSeat['idleArea']), 'planPost', undefined, script),
        backTo,
      ),
  });
  panes.computer.append(blank, switches.element);
  showOriginals();

  /** What the plan's tasks do, in the seat's colour, and the places the plan names with their names; a
   *  place a task outlines is marked by its name alone. */
  function showPlaces(current: ComputerSeat): void {
    const tasks = planMarks(current, ctx.scope.script, deps.map.ownerColour(current.seat), {
      map: own.map,
      vocabulary: words.rules.vocabulary,
    });
    deps.tasks(tasks);
    const outlined = new Set(tasks.flatMap((mark) => (mark.kind === 'area' ? [mark.place] : [])));
    const ids = new Set(
      computerReferences(current).flatMap((reference) =>
        reference.names === 'place' && reference.value !== null ? [reference.value] : [],
      ),
    );
    const places = ctx.scope.script.places
      .filter((place) => ids.has(place.id))
      .map((place) => ({
        kind: outlined.has(place.id) ? ('point' as const) : place.kind,
        hx: place.hx,
        hy: place.hy,
        size: place.kind === 'point' || outlined.has(place.id) ? 0 : place.range,
        label: place.label ?? placeName(place),
        lit: false,
      }));
    deps.marks.showTab({ kind: 'places', places });
  }

  function refresh(): void {
    if (seat === null) return;
    const view = ctx.read();
    const current = plan();
    setHidden(blank, planOf(view.script, current.seat) !== undefined);
    const empty = emptyPlanFields(current).length;
    setHidden(unfilled, empty === 0);
    write(unfilledText, countText(own.unfilled, empty, tag));
    switches.show(current);
    lists.show(current, shown.planReading());
    showPlaces(current);
  }

  function show(next: Seat, tab: PlanTab): void {
    if (next !== seat || tab !== open) slots.close();
    seat = next;
    open = tab;
    // What is left to fill in stands over whichever tab is open.
    panes[tab].prepend(unfilled);
    heldWhenShown = planOf(ctx.scope.script, next) !== undefined;
    refresh();
  }

  return {
    panes,
    show,
    seat: shown.seat,
    refresh,
    focus(key) {
      if (focus.control(key) || focus.lineKey(key) !== null) return;
      // A line an undo took away leaves the keyboard on its list's add button.
      const [list] = key.split(':');
      const add = list === 'conditions' ? ADD_KEYS.conditions : list === 'actions' ? ADD_KEYS.actions : null;
      if (add === null || !focus.control(add)) openPane().focus();
    },
    focusStart() {
      const [first] = emptyPlanFields(plan());
      if (first !== undefined) focus.path(first);
      else if (!focus.control(SWITCH_CONTROL_KEYS.plays)) openPane().focus();
    },
    focusPath: focus.path,
    popover: () => slots.current() ?? lists.adding() ?? lists.options() ?? links.listing(),
    hide() {
      slots.close();
      lists.closeAdding();
      lists.options()?.close();
      links.close();
      deps.marks.showTab({ kind: 'none' });
      deps.tasks([]);
    },
    dispose() {
      focus.dispose();
      slots.dispose();
      lists.closeAdding();
      lists.options()?.close();
      links.close();
      deps.marks.showTab({ kind: 'none' });
      deps.tasks([]);
    },
  };
}
