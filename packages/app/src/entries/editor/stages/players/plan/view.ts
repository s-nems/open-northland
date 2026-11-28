import {
  type ComputerSeat,
  computerReferences,
  type Place,
  type ScriptDocument,
  type Seat,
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
  keptLines,
  moveCondition,
  moveTask,
  type PlanChange,
  type PlanRefusal,
  type PlanStep,
  planEdit,
  planOf,
  type RowDefaults,
  removeCondition,
  removeTask,
  seatControl,
  seatPlan,
  setConditionField,
  setSoldiersPost,
  setTaskField,
  slotUsers,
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
import { dropdownControl } from '../../../../../hud/dom/parts/dropdown.js';
import { createSwitch } from '../../../../../hud/dom/parts/switch.js';
import { bcp47Tag, formatMessage, messages, pluralForm } from '../../../../../i18n/index.js';
import { nodeBounds } from '../../../../../view/picking.js';
import type { PaneState } from '../../../shell/layout.js';
import { createNote } from '../../../shell/note.js';
import { createPopover, type Popover } from '../../../shell/popover.js';
import type { ContentChoices } from '../../rules/addons/choices.js';
import type { GuardedMap, RuleMarks } from '../../rules/map-marks.js';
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
import { seatText } from '../view.js';
import { planRefusalText } from './refusals.js';
import { conditionViews, type PlanLinks, type PlanReading, taskViews } from './rows.js';
import { createPlanSlots } from './slots.js';
import { createSwitches, SWITCH_CONTROL_KEYS } from './switches.js';
import './plan.css';

/** The seconds between two checks of a range condition: the game's turns between scans, each a round
 *  of the seats' handlers. */
const SELDOM_SECONDS = (systems.RANGE_SCAN_TURNS * systems.AI_HANDLER_ROUND_TICKS) / TICKS_PER_SECOND;
/** The controls a seat runs as a computer, the only ones a plan is offered for. */
const COMPUTER_CONTROLS: ReadonlySet<string> = new Set(['computer', 'mapAi']);
/** Both lists' lines move one place up or down. */
const MOVING: ReadonlySet<LineList> = new Set(['conditions', 'actions']);
const KEYS = {
  back: 'plan.back',
  seat: 'plan.seat',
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
  /** „Wróć do listy graczy”. */
  readonly back: () => void;
  /** Show or hide the map pane beside the plan. */
  readonly togglePane: () => void;
  /** Leave the trail `label` in the status bar, whose way back `back` runs here. */
  readonly trail: (label: string, back: { readonly label: string; readonly run: () => void }) => void;
}

/** The plan of one computer-run seat, shown in place of the stage's tabs. */
export interface PlanView {
  readonly element: HTMLElement;
  /** Show `seat`'s plan, drawn anew from the documents in place. */
  show(seat: Seat): void;
  /** The seat whose plan shows. */
  seat(): Seat | null;
  /** Draw the shown plan again from the documents in place, keeping the keyboard where it is. */
  refresh(): void;
  /** Put the keyboard on control `key` of the plan, a line's own or the form's, else on the add button
   *  of the list a line of `key` stood in. */
  focus(key: string): void;
  /** Put the keyboard on the plan's first field to fill in, else on its way back. */
  focusStart(): void;
  /** Put the keyboard on the field `path` of the plan names, as a use or a refusal names it. */
  focusPath(path: readonly (string | number)[]): void;
  setPane(state: PaneState): void;
  /** The popover or dialog open in the plan, which takes the keys. */
  popover(): { close(): void } | null;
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
 * „Plan komputera (dla wprawnych)” (UI.md "Plan komputera"): the wide layout with the seat's switches on
 * the left and its named conditions and tasks on the right, each a line of the Rules stage's own line
 * list with the plan's sentences; what the plan must still fill in, with the way to it; the lines the
 * editor keeps as written. Every edit is one undo step of the Gracze stage.
 */
export function createPlanView(deps: PlanViewDeps): PlanView {
  const { ctx, reading } = deps;
  const { words } = ctx;
  const own = words.players.plan;
  const tag = bcp47Tag();
  const root = element('section', 'editor-plan');
  root.tabIndex = -1;
  let shown: Seat | null = null;
  /** Whether the shown seat held a plan when it was shown: a plan an edit makes blank again goes, for
   *  a seat that held none. */
  let heldWhenShown = true;
  let originals = false;

  const plan = (): ComputerSeat => seatPlan(ctx.scope.script, shown ?? 0);
  const hud = messages().hud;
  const names = (): PlanNames => {
    const current = plan();
    const { signals } = ctx.scope.script;
    return {
      condition: conditionNames(current, reading.context),
      signal: (slot) => {
        const signal = signals.find((each) => each.slot === slot);
        return signal === undefined ? undefined : { label: signal.label, number: signal.slot };
      },
      stance: (stance) => hud[stance],
      ticksPerSecond: TICKS_PER_SECOND,
    };
  };
  const planReading = (): PlanReading => ({
    context: reading.context,
    names: names(),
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
    const was = conditionNames(before, reading.context);
    const now = conditionNames(after, reading.context);
    const changes = after.conditions.flatMap((row, at) => {
      const old = before.conditions[at];
      if (old === undefined || old.slot === row.slot || row.label !== undefined) return [];
      return [formatMessage(own.renumbered.each, { from: was(old.slot) ?? GAP, to: now(row.slot) ?? GAP })];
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

  // ---------- head ----------
  const head = element('header', 'editor-plan__head');
  const titles = element('div', 'editor-plan__titles');
  const title = element('h3', 'on-section');
  const subtitle = element('p', 'editor-note');
  write(subtitle, own.subtitle);
  titles.append(title, subtitle);
  const tools = element('div', 'editor-plan__tools');
  const originalsLabel = element('label', 'editor-plan__originals');
  const originalsText = element('span', '');
  write(originalsText, own.originals);
  const originalsSwitch = createSwitch(own.originals, own.originalsTip, (on) => {
    originals = on;
    originalsSwitch.update(on, true);
    root.dataset.originals = String(on);
  });
  originalsSwitch.update(false, true);
  originalsLabel.append(originalsText, originalsSwitch.element);
  const seatChoice = dropdownControl<string>({
    label: own.seatLabel,
    className: 'on-res-select',
    entries: [],
    active: '',
    onPick: (id) => show(Number(id)),
  });
  seatChoice.button.dataset.focus = KEYS.seat;
  const pane = button('on-button', GLYPH.map);
  const paneLabel = element('span', '');
  pane.append(paneLabel);
  pane.addEventListener('click', () => deps.togglePane());
  const back = button('on-button on-button--primary', GLYPH.back);
  back.append(own.back);
  back.dataset.focus = KEYS.back;
  back.addEventListener('click', () => deps.back());
  tools.append(originalsLabel, seatChoice.root, pane, back);
  head.append(titles, tools);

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
    area: () => root,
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
    actionUp: own.rowUp,
    actionDown: own.rowDown,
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
          ? removeCondition(current, line.index)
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
      focusControl(lineKey(line.list, line.index + by, by < 0 ? 'up' : 'down'));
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
        host: root,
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
      const value: unknown = row === undefined ? undefined : Reflect.get(row, field);
      if (typeof value !== 'boolean') return;
      const next =
        line.list === 'conditions'
          ? setConditionField(current, line.index, field, !value)
          : setTaskField(current, line.index, field, !value);
      commit(next, step(line.list, 'change'), line.index);
      const flipped = line.flips.find((flip) => flip.field === field);
      if (flipped !== undefined)
        ctx.toast(
          formatMessage(words.rules.opened.flipped, { sentence: sentenceText(flipped.sentence, GAP) }),
        );
      focusControl(lineKey(line.list, line.index, `flip:${field}`));
    },
  };
  const lineDeps = { words: lineWords, moves: MOVING, seatChip: reading.names.seatChip, actions };
  const conditionList = createLineList(lineDeps);
  const taskList = createLineList(lineDeps);

  // ---------- a line's links ----------
  const taskName = (at: number): string => formatMessage(own.taskName, { number: at + 1 });
  /** Go to line `at` of `list`, named `label`, leaving the trail back to control `from`, `fromName`. */
  const goTo = (list: LineList, at: number, label: string, from: string, fromName: string): void => {
    focusLine(list, at);
    deps.trail(label, {
      label: formatMessage(words.shell.trailBack, { stage: fromName }),
      run: () => {
        if (!focusControl(from)) back.focus();
      },
    });
  };
  /** The list of the lines that use a condition, open from its link. */
  let listing: Popover | null = null;
  const links: PlanLinks = {
    condition(slot, from) {
      const at = plan().conditions.findIndex((row) => row.slot === slot);
      if (at < 0) return;
      goTo(
        'conditions',
        at,
        names().condition(slot) ?? GAP,
        lineKey('actions', from, 'remark:0'),
        taskName(from),
      );
    },
    users(index, link) {
      listing?.dispose();
      const current = plan();
      const row = current.conditions[index];
      if (row === undefined) return;
      const named = names();
      const name = named.condition(row.slot) ?? GAP;
      const from = lineKey('conditions', index, 'remark:0');
      const users = slotUsers(current, row.slot);
      const entries = [
        ...users.conditions.map((at) => {
          const user = current.conditions[at];
          const label = user === undefined ? GAP : (named.condition(user.slot) ?? GAP);
          return {
            label,
            detail:
              user === undefined
                ? ''
                : sentenceText(planConditionSentence(user, current.seat, reading.context, named), GAP),
            chosen: false,
            pick: () => {
              listing?.close();
              goTo('conditions', at, label, from, name);
            },
          };
        }),
        ...users.tasks.map((at) => {
          const task = current.tasks[at];
          return {
            label: taskName(at),
            detail:
              task === undefined
                ? ''
                : sentenceText(planTaskSentence(task, current.seat, reading.context, named), GAP),
            chosen: false,
            pick: () => {
              listing?.close();
              goTo('actions', at, taskName(at), from, name);
            },
          };
        }),
      ];
      const popover = createPopover(deps.frame(), link, 'editor-slot-menu', own.usersTitle, {
        host: root,
        within: () => root,
      });
      listing = popover;
      const heading = element('h3', 'on-section');
      write(heading, own.usersTitle);
      popover.body.append(heading, choiceList(entries, words.rules.slots, own.usersTitle));
      popover.toggle();
      popover.body.querySelector<HTMLElement>('input, button')?.focus();
    },
  };

  // ---------- adding a line ----------
  let adding: Popover | null = null;
  const defaults = (): RowDefaults => {
    const { script } = ctx.scope;
    const seat = shown ?? 0;
    const other = script.seats.find((entry) => entry.seat !== seat)?.seat ?? seat;
    const tribe = script.seats.find((entry) => entry.seat === seat)?.tribe ?? '';
    const job = deps.choices.soldiers[0]?.slug ?? deps.choices.jobs[0]?.slug ?? '';
    return { seat, other, tribe, job, ticksPerSecond: TICKS_PER_SECOND };
  };
  /** The picker of a new condition or task: each kind by its name and an example of its sentence. */
  function openAdding(list: LineList, anchor: HTMLButtonElement): void {
    adding?.dispose();
    const current = plan();
    const made = defaults();
    const named = names();
    const example = (kind: ConditionKind | TaskKind): string => {
      if (list === 'actions')
        return sentenceText(
          planTaskSentence(blankTask(kind as TaskKind, made), current.seat, reading.context, named),
          GAP,
        );
      const slot = freeConditionSlot(current) ?? 0;
      const row = blankCondition(kind as ConditionKind, slot, current.conditions[0]?.slot ?? slot, made);
      return row === null
        ? ''
        : sentenceText(planConditionSentence(row, current.seat, reading.context, named), GAP);
    };
    const kinds: readonly (ConditionKind | TaskKind)[] = list === 'conditions' ? CONDITION_KINDS : TASK_KINDS;
    const label = list === 'conditions' ? own.conditions.pickTitle : own.tasks.pickTitle;
    const popover = createPopover(deps.frame(), anchor, 'editor-slot-menu', label, {
      host: root,
      within: () => root,
    });
    adding = popover;
    const heading = element('h3', 'on-section');
    write(heading, label);
    const kindName = (kind: ConditionKind | TaskKind): string =>
      list === 'conditions' ? own.conditions.kinds[kind as ConditionKind] : own.tasks.kinds[kind as TaskKind];
    const entries = kinds.map((kind) => ({
      label: kindName(kind),
      detail: example(kind),
      chosen: false,
      pick: () => add(list, kind),
    }));
    popover.body.append(heading, choiceList(entries, words.rules.slots, label));
    popover.toggle();
    popover.body.querySelector<HTMLElement>('input, button')?.focus();
  }
  function add(list: LineList, kind: ConditionKind | TaskKind): void {
    adding?.close();
    adding?.dispose();
    adding = null;
    const current = plan();
    const change =
      list === 'conditions'
        ? addCondition(current, kind as ConditionKind, defaults())
        : addTask(current, kind as TaskKind, defaults());
    if (!('plan' in change)) {
      notes[list].say(refusalOf(change));
      focusControl(list === 'conditions' ? KEYS.addCondition : KEYS.addTask);
      return;
    }
    const at = (list === 'conditions' ? change.plan.conditions : change.plan.tasks).length - 1;
    commit(change.plan, list === 'conditions' ? 'conditionAdd' : 'taskAdd', at);
    focusLine(list, at);
  }
  const addButton = (list: LineList, text: string, key: string): HTMLButtonElement => {
    const control = button('on-button', GLYPH.plus);
    control.append(text);
    control.dataset.focus = key;
    control.addEventListener('click', () => openAdding(list, control));
    return control;
  };

  const section = (heading: string, note: string) => {
    const title = element('h4', 'on-section');
    write(title, heading);
    const line = element('p', 'editor-note');
    write(line, note);
    return [title, line];
  };
  const conditionsEmpty = element('p', 'editor-note');
  write(conditionsEmpty, own.conditions.empty);
  const tasksEmpty = element('p', 'editor-note');
  write(tasksEmpty, own.tasks.empty);
  const conditionAdd = element('div', 'editor-rule__add');
  conditionAdd.append(
    addButton('conditions', own.conditions.add, KEYS.addCondition),
    notes.conditions.element,
  );
  const taskAdd = element('div', 'editor-rule__add');
  taskAdd.append(addButton('actions', own.tasks.add, KEYS.addTask), notes.actions.element);
  const kept = element('section', 'editor-plan__kept');
  const keptList = element('ul', 'editor-plan__keptlist');
  const keptNote = element('p', 'editor-note');
  write(keptNote, own.kept.note);
  const keptTitle = element('h4', 'on-section');
  write(keptTitle, own.kept.title);
  kept.append(keptTitle, keptNote, keptList);

  const lines = element('section', 'editor-plan__lines');
  lines.append(
    ...section(own.conditions.title, own.conditions.note),
    conditionList.element,
    conditionsEmpty,
    conditionAdd,
    ...section(own.tasks.title, own.tasks.note),
    taskList.element,
    tasksEmpty,
    taskAdd,
    kept,
  );

  const placeName = (place: Place): string => placeWhere(place, { reading, words: words.rules });
  const switches = createSwitches({
    ctx,
    plan,
    commit: (next, at) => commit(next, at),
    where: placeName,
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
  const body = element('div', 'editor-plan__body');
  body.append(switches.element, lines);
  root.append(head, blank, unfilled, body);

  /** Bring the control of `key` into view and give it the keyboard; whether the plan shows one. */
  function focusControl(key: string): boolean {
    const control =
      root.querySelector<HTMLElement>(`[data-focus="${CSS.escape(key)}"]`) ??
      root.querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"]`);
    if (control === null || control.closest('[hidden]') !== null) return false;
    control.focus({ preventScroll: true });
    control.scrollIntoView({ block: 'nearest' });
    return true;
  }
  function focusLine(list: LineList, at: number): void {
    focusLineKey(lineKey(list, at, 'line'));
  }
  /** Put the keyboard on the first control of the line of `key`; whether the plan shows it. */
  function focusLineKey(key: string): boolean {
    const line = root.querySelector<HTMLElement>(`[data-line="${CSS.escape(key)}"]`);
    const first = line?.querySelector<HTMLElement>('[data-focus]');
    if (line === null || first === null || first === undefined) return false;
    first.focus({ preventScroll: true });
    line.scrollIntoView({ block: 'nearest' });
    return true;
  }
  function focusPath(path: readonly (string | number)[]): void {
    const [list, index] = path;
    if (!focusControl(pathKey(path)) && typeof index === 'number')
      focusLine(list === 'tasks' ? 'actions' : 'conditions', index);
  }

  /** The places the plan names, drawn on the map pane with their names. */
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
    write(title, formatMessage(own.title, { player: seatText(words.players, view, current.seat) }));
    const computers = view.script.seats.filter((entry) =>
      COMPUTER_CONTROLS.has(seatControl(view.script, entry)),
    );
    seatChoice.setEntries(
      computers.map((entry) => ({
        id: String(entry.seat),
        label: seatText(words.players, view, entry.seat),
      })),
    );
    seatChoice.setActive(String(current.seat));
    setHidden(blank, planOf(view.script, current.seat) !== undefined);
    const empty = emptyPlanFields(current).length;
    setHidden(unfilled, empty === 0);
    write(unfilledText, formatMessage(pluralForm(empty, own.unfilled, tag), { count: empty }));
    switches.show(current);
    const read = planReading();
    const conditionLines: LineView[] = conditionViews(current, read, links);
    const taskLines: LineView[] = taskViews(current, read, links);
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
    root.dataset.originals = String(originals);
    showPlaces(current);
  }

  function show(seat: Seat): void {
    if (seat !== shown) slots.close();
    shown = seat;
    heldWhenShown = planOf(ctx.scope.script, seat) !== undefined;
    refresh();
  }

  return {
    element: root,
    show,
    seat: () => shown,
    refresh,
    focus(key) {
      if (focusControl(key) || focusLineKey(key)) return;
      // A line an undo took away leaves the keyboard on its list's add button.
      const [list] = key.split(':');
      const add = list === 'conditions' ? KEYS.addCondition : list === 'actions' ? KEYS.addTask : null;
      if (add === null || !focusControl(add)) back.focus();
    },
    focusStart() {
      const [first] = emptyPlanFields(plan());
      if (first === undefined) back.focus();
      else focusPath(first);
    },
    focusPath,
    setPane(state) {
      write(paneLabel, state === 'open' ? words.shell.hideMap : words.shell.showMap);
    },
    popover: () =>
      slots.current() ?? (adding?.open === true ? adding : listing?.open === true ? listing : null),
    dispose() {
      slots.dispose();
      adding?.dispose();
      listing?.dispose();
      deps.marks.showTab({ kind: 'none' });
    },
  };
}
