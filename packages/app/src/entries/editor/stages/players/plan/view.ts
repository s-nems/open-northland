import {
  type ComputerSeat,
  computerReferences,
  conditionSlot,
  type Place,
  type ScriptDocument,
  type Seat,
  signalSlots,
} from '@open-northland/data/map-format';
import {
  addCondition,
  addTask,
  blankCondition,
  blankTask,
  CONDITION_KINDS,
  type ConditionKind,
  emptyPlanFields,
  freeConditionSlot,
  isPlanCondition,
  keptLines,
  moveCondition,
  moveTask,
  type PlanChange,
  type PlanRefusal,
  type PlanStep,
  planEdit,
  planFlag,
  planOf,
  type RowDefaults,
  removeCondition,
  removeTask,
  seatPlan,
  setConditionField,
  setSoldiersPost,
  setTaskField,
  signalForCondition,
  TASK_KINDS,
  type TaskKind,
} from '@open-northland/editor/players';
import {
  conditionNames,
  type PlanNames,
  planConditionSentence,
  planTaskSentence,
  sentenceText,
} from '@open-northland/editor/rules';
import { systems, TICKS_PER_SECOND } from '@open-northland/sim';
import { GLYPH } from '../../../../../hud/dom/icons.js';
import { button, element, setHidden, write } from '../../../../../hud/dom/parts/dom.js';
import { createSwitch } from '../../../../../hud/dom/parts/switch.js';
import { bcp47Tag, formatMessage, messages, pluralForm } from '../../../../../i18n/index.js';
import { nodeBounds } from '../../../../../view/picking.js';
import type { EditorDialog } from '../../../shell/dialog.js';
import { createFlash } from '../../../shell/flash.js';
import { createNote } from '../../../shell/note.js';
import type { ContentChoices } from '../../rules/addons/choices.js';
import { type GuardedMap, mapPlaceOf, type RuleMarks } from '../../rules/map-marks.js';
import {
  createLineList,
  type LineActions,
  type LineWords,
  lineKey,
  slotNoun,
} from '../../rules/opened/line-view.js';
import type { LineList, LineView } from '../../rules/opened/lines.js';
import { GAP, type RuleReading } from '../../rules/reading.js';
import { choiceList } from '../../rules/slots/choice-list.js';
import { placeWhere } from '../../rules/slots/entries.js';
import type { PlayersContext } from '../context.js';
import { planRefusalText } from './refusals.js';
import {
  conditionViews,
  leadSlot,
  type PlanLinks,
  type PlanReading,
  type PlanUser,
  taskViews,
  USES_MARK,
  userName,
  usersOf,
} from './rows.js';
import { createPlanSlots } from './slots.js';
import { createSwitches, SWITCH_CONTROL_KEYS } from './switches.js';
import { openPlanWindow } from './window.js';
import './plan.css';

/** The seconds between two checks of a range condition: the game's turns between scans, each a round
 *  of the seats' handlers. */
const SELDOM_SECONDS = (systems.RANGE_SCAN_TURNS * systems.AI_HANDLER_ROUND_TICKS) / TICKS_PER_SECOND;
/** The plan's parts, a tab of the player's detail each: what the computer does, its named conditions
 *  and its tasks. */
export const PLAN_TABS = ['computer', 'conditions', 'tasks'] as const;
export type PlanTab = (typeof PLAN_TABS)[number];
const KEYS = {
  unfilled: 'plan.unfilled',
  addCondition: 'conditions:add',
  addTask: 'actions:add',
} as const;
/** The undo step of each edit of a line of either list. */
type RowEdit = 'remove' | 'move' | 'change';
const ROW_STEPS: Readonly<Record<LineList, Readonly<Record<RowEdit, PlanStep>>>> = {
  conditions: { remove: 'conditionRemove', move: 'conditionMove', change: 'condition' },
  actions: { remove: 'taskRemove', move: 'taskMove', change: 'task' },
};

export interface PlanViewDeps {
  readonly ctx: PlayersContext;
  readonly reading: RuleReading;
  readonly choices: ContentChoices;
  readonly frame: () => HTMLElement;
  readonly scale: () => number;
  readonly map: GuardedMap;
  readonly marks: RuleMarks;
  /** Leave the trail `label` in the status bar, whose way back `back` runs here. */
  readonly trail: (label: string, back: { readonly label: string; readonly run: () => void }) => void;
  /** Open tab `tab` of the player's detail and show the plan on it. */
  readonly openTab: (tab: PlanTab) => void;
}

/** The plan of one computer-run seat, shown on three tabs of its detail. */
export interface PlanView {
  readonly panes: Readonly<Record<PlanTab, HTMLElement>>;
  /** Show `seat`'s plan with tab `tab` open, drawn anew from the documents in place. */
  show(seat: Seat, tab: PlanTab): void;
  /** The seat whose plan shows. */
  seat(): Seat | null;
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

/** The key of the control a plan field's path names: a line's slot, or the soldiers' post. */
export function pathKey(path: readonly (string | number)[]): string {
  const [list, index, ...field] = path;
  if (list === 'defaultPosition') return SWITCH_CONTROL_KEYS.post;
  const shown = list === 'tasks' ? 'actions' : 'conditions';
  return lineKey(shown, Number(index), `slot:${field.join('.')}`);
}

/**
 * The plan of a seat's computer on three tabs: „Komputer” is what the computer does, switch by switch;
 * „Warunki” its named conditions; „Zadania” its tasks, then the lines the editor keeps as written. A
 * condition and a task are each a line of the Rules stage's own line list with the plan's sentences.
 * What the plan must still fill in stands over the open tab with the way to it. Every edit is one undo
 * step of the Gracze stage.
 */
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
  /** Outlines the line a jump from afar lands on, so a mouse user sees it while it was in view. */
  const lit = createFlash();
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
  let shown: Seat | null = null;
  /** Whether the shown seat held a plan when it was shown: a plan an edit makes blank again goes, for
   *  a seat that held none. */
  let heldWhenShown = true;
  let originals = false;

  const plan = (): ComputerSeat => seatPlan(ctx.scope.script, shown ?? 0);
  const hud = messages().hud;
  const slotsOf = () => signalSlots(ctx.scope.script.signals);
  const names = (): PlanNames => {
    const current = plan();
    const { signals } = ctx.scope.script;
    return {
      condition: conditionNames(current, reading.context, slotsOf()),
      signal: (id) => {
        const signal = signals.find((each) => each.id === id);
        return signal === undefined ? undefined : { label: signal.label, number: signal.slot };
      },
      stance: (stance) => hud[stance],
    };
  };
  const planReading = (): PlanReading => ({
    context: reading.context,
    names: names(),
    signals: slotsOf(),
    words: own,
    seldomSeconds: SELDOM_SECONDS,
    tag,
  });
  const refusalOf = (change: PlanRefusal): string =>
    planRefusalText(own.refusals, change, plan(), names(), words.rules.vocabulary.values.list);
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
    const signals = slotsOf();
    const was = conditionNames(before, reading.context, signals);
    const now = conditionNames(after, reading.context, signals);
    const changes = after.conditions.flatMap((row, at) => {
      const old = before.conditions[at];
      const from = old === undefined ? undefined : conditionSlot(old, signals);
      const to = conditionSlot(row, signals);
      if (from === undefined || to === undefined || from === to || row.label !== undefined) return [];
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
  const unfilledGo = button('editor-players__link');
  write(unfilledGo, own.unfilledGo);
  unfilledGo.dataset.focus = KEYS.unfilled;
  unfilledGo.addEventListener('click', () => {
    const [first] = emptyPlanFields(plan());
    if (first !== undefined) focusPath(first);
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
    plan,
    names,
    commit: (next, step, at, made) => commit(next, step, at, made),
    refusal: refusalOf,
    toast: (text) => ctx.toast(text),
    map: deps.map,
    marks: deps.marks,
    nodes: nodeBounds(ctx.scope.terrain),
  });
  const lineWords: LineWords = {
    ...words.rules.opened,
    slots: own.slots,
    unshownTip: own.choices.combinedAdd,
    removeLine: own.removeRow,
  };
  const step = (list: LineList, kind: RowEdit): PlanStep => ROW_STEPS[list][kind];
  const kindAt = (list: LineList, index: number): string | undefined =>
    (list === 'conditions' ? plan().conditions[index] : plan().tasks[index])?.kind;
  const notes = { conditions: createNote(), actions: createNote() };
  const actions: LineActions = {
    remove(line) {
      const current = plan();
      const change: PlanChange =
        line.list === 'conditions'
          ? removeCondition(current, line.index, slotsOf())
          : { plan: removeTask(current, line.index) };
      if (!('plan' in change)) {
        notes[line.list].say(refusalOf(change));
        return;
      }
      commit(change.plan, step(line.list, 'remove'), line.index);
      // The keyboard goes to the line before, else to the one that took the first's place, else to the
      // list's add button.
      const near = Math.max(0, line.index - 1);
      if (!focusControl(lineKey(line.list, near, 'remove')))
        focusControl(line.list === 'conditions' ? KEYS.addCondition : KEYS.addTask);
    },
    move(line, by) {
      const current = plan();
      const next =
        line.list === 'conditions'
          ? moveCondition(current, line.index, by)
          : moveTask(current, line.index, by);
      commit(next, step(line.list, 'move'), line.index + by);
      return line.index + by;
    },
    // A plan's line starts no shortcut.
    shortcut: () => undefined,
    slot(line, field, anchor, within, partShown) {
      const kind = kindAt(line.list, line.index);
      if (kind === undefined) return;
      const keys = [
        lineKey(line.list, line.index, `slot:${field}`),
        lineKey(line.list, line.index, `chip:${field}`),
      ];
      slots.open({
        list: line.list,
        index: line.index,
        kind,
        field,
        anchor,
        host: openPane(),
        optional: within === null ? null : { shown: partShown },
        noun: slotNoun(lineWords, field, within),
        sentence: sentenceText(line.sentence, GAP),
        refocus: () => {
          keys.some(focusControl);
        },
      });
    },
    flip(line, field) {
      const current = plan();
      const row = line.list === 'conditions' ? current.conditions[line.index] : current.tasks[line.index];
      const value = row === undefined ? undefined : planFlag(row, field);
      if (value === undefined) return;
      const next =
        line.list === 'conditions'
          ? setConditionField(current, line.index, field, !value)
          : setTaskField(current, line.index, field, !value);
      commit(next, step(line.list, 'change'), line.index);
      focusControl(lineKey(line.list, line.index, `flip:${field}`));
    },
  };
  /** Take `line` to place `to` of its list, a place at a time as the plan moves a row, in one step. */
  const dropLine = (line: LineView, to: number): void => {
    const by = to > line.index ? 1 : -1;
    let next = plan();
    for (let at = line.index; at !== to; at += by)
      next = line.list === 'conditions' ? moveCondition(next, at, by) : moveTask(next, at, by);
    commit(next, step(line.list, 'move'), to);
  };
  const lineDeps = {
    words: lineWords,
    seatChip: reading.names.seatChip,
    actions,
    handle: { label: own.handle, drop: dropLine },
    follow: {
      label: own.goCondition,
      run(line: LineView, field: string) {
        const row = line.list === 'conditions' ? plan().conditions[line.index] : plan().tasks[line.index];
        const slot = row === undefined ? undefined : leadSlot(row, field);
        if (slot !== undefined) links.condition(slot, line, field);
      },
    },
    showOnMap: {
      words: words.shell,
      at: (line: LineView, field: string) => deps.marks.shower(line.stored(field)),
    },
  };
  const conditionList = createLineList(lineDeps);
  const taskList = createLineList(lineDeps);

  // ---------- a line's links ----------
  /** Go to line `at` of `list`, named `label`, leaving the trail back to control `from`, `fromName`. */
  const goTo = (list: LineList, at: number, label: string, from: string, fromName: string): void => {
    lit.show(focusLine(list, at));
    deps.trail(label, {
      label: formatMessage(words.shell.trailBack, { stage: fromName }),
      run: () => {
        if (!focusControl(from)) openPane().focus();
      },
    });
  };
  /** The window of the lines that use a condition, open from its mark. */
  let listing: EditorDialog | null = null;
  /** Close the uses' window for a pick, which hands the keyboard on itself. */
  const closeListing = (): void => {
    const open = listing;
    listing = null;
    open?.close();
  };
  /** What leads from condition `index` to the rows that use it: its mark's key and its own name. */
  const usesOf = (index: number, current: ComputerSeat) => {
    const row = current.conditions[index];
    const slot = row === undefined ? undefined : conditionSlot(row, slotsOf());
    return slot === undefined
      ? null
      : {
          slot,
          from: lineKey('conditions', index, `mark:${USES_MARK}`),
          name: names().condition(slot) ?? GAP,
        };
  };
  const goToUser = (index: number, user: PlanUser): void => {
    const current = plan();
    const uses = usesOf(index, current);
    if (uses === null) return;
    goTo(user.list, user.index, userName(current, user, planReading()), uses.from, uses.name);
  };
  const links: PlanLinks = {
    condition(slot, line, field) {
      const current = plan();
      const signals = slotsOf();
      const at = current.conditions.findIndex((row) => conditionSlot(row, signals) === slot);
      if (at < 0) return;
      const from = userName(current, { list: line.list, index: line.index }, planReading());
      goTo(
        'conditions',
        at,
        names().condition(slot) ?? GAP,
        lineKey(line.list, line.index, `lead:${field}`),
        from,
      );
    },
    user: goToUser,
    users(index) {
      closeListing();
      const current = plan();
      const uses = usesOf(index, current);
      if (uses === null) return;
      const named = names();
      const read = planReading();
      const sentenceOf = ({ list, index: at }: PlanUser): string => {
        const user = list === 'conditions' ? current.conditions[at] : current.tasks[at];
        if (user === undefined) return '';
        return sentenceText(
          isPlanCondition(user)
            ? planConditionSentence(user, current.seat, reading.context, named)
            : planTaskSentence(user, current.seat, reading.context, named),
          GAP,
        );
      };
      const entries = usersOf(current, uses.slot).map((user) => ({
        label: userName(current, user, read),
        detail: sentenceOf(user),
        chosen: false,
        pick: () => {
          closeListing();
          goToUser(index, user);
        },
      }));
      listing = openPlanWindow({
        title: own.usersTitle,
        subtitle: `${uses.name}: ${sentenceOf({ list: 'conditions', index })}`,
        wide: true,
        list: choiceList(entries, words.rules.slots, own.usersTitle),
        buttons: [],
        scale: deps.scale(),
        closeLabel: hud.shell.close,
        closed: () => {
          if (listing === null) return;
          listing = null;
          focusControl(uses.from);
        },
      });
    },
  };

  // ---------- adding a line ----------
  let adding: EditorDialog | null = null;
  const addKey = (list: LineList): string => (list === 'conditions' ? KEYS.addCondition : KEYS.addTask);
  /** What a new row reads off the map, and the script a new signal condition's signal was made in. */
  const defaults = (): { readonly row: RowDefaults; readonly made: ScriptDocument } => {
    const { script } = ctx.scope;
    const seat = shown ?? 0;
    const other = script.seats.find((entry) => entry.seat !== seat)?.seat ?? seat;
    const tribe = script.seats.find((entry) => entry.seat === seat)?.tribe ?? '';
    const job = deps.choices.soldiers[0]?.slug ?? deps.choices.jobs[0]?.slug ?? '';
    const waited = signalForCondition(script, plan());
    return {
      row: { seat, other, tribe, job, signal: waited?.signal ?? null },
      made: waited?.script ?? script,
    };
  };
  /** The window that adds a condition or a task: each kind by its name beside an example of its
   *  sentence. */
  function openAdding(list: LineList): void {
    const current = plan();
    const made = defaults().row;
    const named = names();
    const signals = slotsOf();
    const example = (kind: ConditionKind | TaskKind): string => {
      if (list === 'actions')
        return sentenceText(
          planTaskSentence(blankTask(kind as TaskKind, made), current.seat, reading.context, named),
          GAP,
        );
      const slot = freeConditionSlot(current, signals) ?? 0;
      const first = current.conditions[0];
      const source = (first === undefined ? undefined : conditionSlot(first, signals)) ?? slot;
      const row = blankCondition(kind as ConditionKind, slot, source, made);
      return row === null
        ? ''
        : sentenceText(planConditionSentence(row, current.seat, reading.context, named), GAP);
    };
    const kinds: readonly (ConditionKind | TaskKind)[] = list === 'conditions' ? CONDITION_KINDS : TASK_KINDS;
    const listWords = list === 'conditions' ? own.conditions : own.tasks;
    const kindName = (kind: ConditionKind | TaskKind): string =>
      list === 'conditions' ? own.conditions.kinds[kind as ConditionKind] : own.tasks.kinds[kind as TaskKind];
    const entries = kinds.map((kind) => ({
      label: kindName(kind),
      detail: formatMessage(words.rules.picker.example, { example: example(kind) }),
      chosen: false,
      pick: () => add(list, kind),
    }));
    adding = openPlanWindow({
      title: listWords.pickTitle,
      subtitle: listWords.hint,
      wide: true,
      list: choiceList(entries, words.rules.slots, listWords.pickTitle),
      buttons: [],
      scale: deps.scale(),
      closeLabel: hud.shell.close,
      closed: () => {
        if (adding === null) return;
        adding = null;
        focusControl(addKey(list));
      },
    });
  }
  /** Close the window that adds a line, for a pick, which hands the keyboard on itself. */
  const closeAdding = (): void => {
    const open = adding;
    adding = null;
    open?.close();
  };
  function add(list: LineList, kind: ConditionKind | TaskKind): void {
    closeAdding();
    const current = plan();
    const { row, made } = defaults();
    const change =
      list === 'conditions'
        ? addCondition(current, kind as ConditionKind, row, signalSlots(made.signals))
        : addTask(current, kind as TaskKind, row);
    if (!('plan' in change)) {
      notes[list].say(refusalOf(change));
      focusControl(addKey(list));
      return;
    }
    const at = (list === 'conditions' ? change.plan.conditions : change.plan.tasks).length - 1;
    // A signal condition's signal, made for it, comes in the same step.
    const waits = list === 'conditions' && kind === 'onExternal';
    commit(change.plan, list === 'conditions' ? 'conditionAdd' : 'taskAdd', at, waits ? made : undefined);
    focusLine(list, at, true);
  }
  /** Under a list, where its next line goes: what the list refused, and the button that adds a line, as
   *  „Dodaj gracza” adds a player, which stays in view while the list runs past the column. */
  const addRow = (list: LineList, text: string): HTMLElement => {
    const row = element('div', 'editor-plan__add');
    const control = button('on-button on-button--primary', GLYPH.plus);
    control.append(text);
    control.dataset.focus = addKey(list);
    control.addEventListener('click', () => openAdding(list));
    row.append(notes[list].element, control);
    return row;
  };
  /** The one line an author needs about a list, over it. */
  const hintLine = (hint: string): HTMLElement => {
    const line = element('p', 'editor-note editor-plan__hint');
    write(line, hint);
    return line;
  };
  const conditionsEmpty = element('p', 'editor-note');
  write(conditionsEmpty, own.conditions.empty);
  const tasksEmpty = element('p', 'editor-note');
  write(tasksEmpty, own.tasks.empty);
  const kept = element('section', 'editor-plan__kept');
  const keptList = element('ul', 'editor-plan__keptlist');
  const keptNote = element('p', 'editor-note');
  write(keptNote, own.kept.note);
  const keptTitle = element('h4', 'on-section');
  write(keptTitle, own.kept.title);
  kept.append(keptTitle, keptNote, keptList);

  panes.conditions.append(
    hintLine(own.conditions.hint),
    conditionList.element,
    conditionsEmpty,
    addRow('conditions', own.conditions.add),
    originalsRow(),
  );
  panes.tasks.append(
    hintLine(own.tasks.hint),
    taskList.element,
    tasksEmpty,
    addRow('actions', own.tasks.add),
    originalsRow(),
    kept,
  );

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
          commit(
            setSoldiersPost(plan(), id as ComputerSeat['defaultPosition']),
            'planPost',
            undefined,
            script,
          ),
        backTo,
      ),
  });
  panes.computer.append(blank, switches.element);
  showOriginals();

  /** Open the tab of the control of `key`, bring the control into view and give it the keyboard;
   *  whether the plan shows one. */
  function focusControl(key: string): boolean {
    const control = find(`[data-focus="${CSS.escape(key)}"]`) ?? find(`[data-key="${CSS.escape(key)}"]`);
    if (control === null) return false;
    reveal(control);
    if (control.closest('[hidden]') !== null) return false;
    control.focus({ preventScroll: true });
    control.scrollIntoView({ block: 'nearest' });
    return true;
  }
  function focusLine(list: LineList, at: number, unfilledFirst = false): HTMLElement | null {
    return focusLineKey(lineKey(list, at, 'line'), unfilledFirst);
  }
  /** Open the tab of the line of `key` and put the keyboard on its first control, or with
   *  `unfilledFirst` on the first slot it has yet to fill; the line, null while the plan lacks it. */
  function focusLineKey(key: string, unfilledFirst = false): HTMLElement | null {
    const line = find(`[data-line="${CSS.escape(key)}"]`);
    const first =
      (unfilledFirst ? line?.querySelector<HTMLElement>('[data-focus][data-empty]') : null) ??
      line?.querySelector<HTMLElement>('[data-focus]');
    if (line === null || first === null || first === undefined) return null;
    reveal(line);
    first.focus({ preventScroll: true });
    line.scrollIntoView({ block: 'nearest' });
    return line;
  }
  /** Land on the field `path` names, coming from afar, and outline its line, or the control outside a
   *  line, for a moment. */
  function focusPath(path: readonly (string | number)[]): void {
    const [list, index] = path;
    if (focusControl(pathKey(path))) {
      const landed = document.activeElement;
      lit.show(landed instanceof HTMLElement ? (landed.closest<HTMLElement>('[data-line]') ?? landed) : null);
    } else if (typeof index === 'number')
      lit.show(focusLine(list === 'tasks' ? 'actions' : 'conditions', index));
  }

  /** The places the plan names, drawn on the map with their names. */
  function showPlaces(current: ComputerSeat): void {
    const ids = new Set(
      computerReferences(current).flatMap((reference) =>
        reference.names === 'place' && reference.value !== null ? [reference.value] : [],
      ),
    );
    const places = ctx.scope.script.places
      .filter((place) => ids.has(place.id))
      .map((place) => ({
        kind: place.kind,
        hx: place.hx,
        hy: place.hy,
        size: place.kind === 'area' ? place.range : place.kind === 'square' ? place.half : 0,
        label: place.label ?? placeName(place),
        lit: false,
      }));
    deps.marks.showTab({ kind: 'places', places });
  }

  function refresh(): void {
    if (shown === null) return;
    const view = ctx.read();
    const current = plan();
    setHidden(blank, planOf(view.script, current.seat) !== undefined);
    const empty = emptyPlanFields(current).length;
    setHidden(unfilled, empty === 0);
    write(unfilledText, formatMessage(pluralForm(empty, own.unfilled, tag), { count: empty }));
    switches.show(current);
    const read = planReading();
    const conditionLines: LineView[] = conditionViews(current, read, links);
    const taskLines: LineView[] = taskViews(current, read);
    conditionList.update(conditionLines);
    taskList.update(taskLines);
    setHidden(conditionsEmpty, conditionLines.length > 0);
    setHidden(tasksEmpty, taskLines.length > 0);
    const keptRows = keptLines(current);
    setHidden(kept, keptRows.length === 0);
    keptList.replaceChildren(
      ...keptRows.map((line) => {
        const item = element('li', 'editor-plan__keptline');
        const code = element('code', '');
        write(code, [line.key, ...line.values].join(' '));
        const where = element('small', 'editor-note');
        write(
          where,
          line.before === null ? own.kept.after : formatMessage(own.kept.before, { number: line.before + 1 }),
        );
        item.append(code, where);
        return item;
      }),
    );
    showPlaces(current);
  }

  function show(seat: Seat, tab: PlanTab): void {
    if (seat !== shown || tab !== open) slots.close();
    shown = seat;
    open = tab;
    // What is left to fill in stands over whichever tab is open.
    panes[tab].prepend(unfilled);
    heldWhenShown = planOf(ctx.scope.script, seat) !== undefined;
    refresh();
  }

  return {
    panes,
    show,
    seat: () => shown,
    refresh,
    focus(key) {
      if (focusControl(key) || focusLineKey(key) !== null) return;
      // A line an undo took away leaves the keyboard on its list's add button.
      const [list] = key.split(':');
      const add = list === 'conditions' ? KEYS.addCondition : list === 'actions' ? KEYS.addTask : null;
      if (add === null || !focusControl(add)) openPane().focus();
    },
    focusStart() {
      const [first] = emptyPlanFields(plan());
      if (first !== undefined) focusPath(first);
      else if (!focusControl(SWITCH_CONTROL_KEYS.plays)) openPane().focus();
    },
    focusPath,
    popover: () => slots.current() ?? adding ?? listing,
    hide() {
      slots.close();
      closeAdding();
      closeListing();
      deps.marks.showTab({ kind: 'none' });
    },
    dispose() {
      lit.dispose();
      slots.dispose();
      closeAdding();
      closeListing();
      deps.marks.showTab({ kind: 'none' });
    },
  };
}
