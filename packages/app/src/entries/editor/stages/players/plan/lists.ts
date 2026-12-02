import {
  type ComputerSeat,
  conditionSlot,
  type ScriptDocument,
  type Seat,
  type SignalSlots,
  signalSlots,
} from '@open-northland/data/map-format';
import {
  addCondition,
  addTask,
  blankCondition,
  blankTask,
  CONDITION_KINDS,
  type ConditionKind,
  freeConditionSlot,
  moveCondition,
  moveTask,
  type PlanChange,
  type PlanRefusal,
  type PlanStep,
  planFlag,
  type RowDefaults,
  removeCondition,
  removeTask,
  setConditionField,
  setTaskField,
  signalForCondition,
  TASK_KINDS,
  type TaskKind,
} from '@open-northland/editor/players';
import {
  type PlanNames,
  planConditionSentence,
  planTaskSentence,
  sentenceText,
} from '@open-northland/editor/rules';
import { GLYPH } from '../../../../../hud/dom/icons.js';
import { button, element, setHidden, write } from '../../../../../hud/dom/parts/dom.js';
import { formatMessage, messages } from '../../../../../i18n/index.js';
import type { EditorDialog } from '../../../shell/dialog.js';
import { createNote } from '../../../shell/note.js';
import type { ContentChoices } from '../../rules/addons/choices.js';
import type { RuleMarks } from '../../rules/map-marks.js';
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
import type { PlayersContext } from '../context.js';
import type { PlanFocus } from './focus.js';
import { conditionViews, leadSlot, type PlanLinks, type PlanReading, taskViews } from './rows.js';
import type { PlanSlots } from './slots/slots.js';
import { openPlanWindow } from './window.js';

/** The control under each list that adds a line to it. */
export const ADD_KEYS: Readonly<Record<LineList, string>> = {
  conditions: 'conditions:add',
  actions: 'actions:add',
};
/** The undo step of each edit of a line of either list. */
type RowEdit = 'remove' | 'move' | 'change';
const ROW_STEPS: Readonly<Record<LineList, Readonly<Record<RowEdit, PlanStep>>>> = {
  conditions: { remove: 'conditionRemove', move: 'conditionMove', change: 'condition' },
  actions: { remove: 'taskRemove', move: 'taskMove', change: 'task' },
};

export interface PlanListsDeps {
  readonly ctx: PlayersContext;
  readonly reading: RuleReading;
  readonly choices: ContentChoices;
  readonly marks: RuleMarks;
  readonly scale: () => number;
  /** The plan shown, as the script holds it, or blank. */
  readonly plan: () => ComputerSeat;
  readonly names: () => PlanNames;
  readonly signals: () => SignalSlots;
  /** The seat whose plan shows. */
  readonly seat: () => Seat | null;
  /** Put `next` in place as the shown seat's plan as step `step` of row `at`, with `made`, the script a
   *  thing the row names was made in first, then draw it. */
  readonly commit: (next: ComputerSeat, step: PlanStep, at?: number, made?: ScriptDocument) => void;
  /** The words of a refusal of the plan. */
  readonly refusal: (change: PlanRefusal) => string;
  readonly slots: PlanSlots;
  readonly links: PlanLinks;
  readonly focus: PlanFocus;
  /** The open tab's pane, where a slot's popover stands. */
  readonly area: () => HTMLElement;
}

/** „Warunki” and „Zadania”: the plan's conditions and tasks as lines of the Rules stage's own line
 *  list, and under each list the button that adds a line. */
export interface PlanLists {
  /** What each list's tab holds over its „Oryginalne nazwy”. */
  readonly conditions: readonly HTMLElement[];
  readonly tasks: readonly HTMLElement[];
  /** Draw the lines of `current` as `read` reads them. */
  show(current: ComputerSeat, read: PlanReading): void;
  /** The window that adds a line, while it is open. */
  adding(): EditorDialog | null;
  /** Close the window that adds a line, for a pick, which hands the keyboard on itself. */
  closeAdding(): void;
}

export function createPlanLists(deps: PlanListsDeps): PlanLists {
  const { ctx, reading, focus, plan } = deps;
  const { words } = ctx;
  const own = words.players.plan;
  const hud = messages().hud;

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
          ? removeCondition(current, line.index, deps.signals())
          : { plan: removeTask(current, line.index) };
      if (!('plan' in change)) {
        notes[line.list].say(deps.refusal(change));
        return;
      }
      deps.commit(change.plan, step(line.list, 'remove'), line.index);
      // The keyboard goes to the line before, else to the one that took the first's place, else to the
      // list's add button.
      const near = Math.max(0, line.index - 1);
      if (!focus.control(lineKey(line.list, near, 'remove'))) focus.control(ADD_KEYS[line.list]);
    },
    move(line, by) {
      const current = plan();
      const next =
        line.list === 'conditions'
          ? moveCondition(current, line.index, by)
          : moveTask(current, line.index, by);
      deps.commit(next, step(line.list, 'move'), line.index + by);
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
      deps.slots.open({
        list: line.list,
        index: line.index,
        kind,
        field,
        anchor,
        host: deps.area(),
        optional: within === null ? null : { shown: partShown },
        noun: slotNoun(lineWords, field, within),
        sentence: sentenceText(line.sentence, GAP),
        refocus: () => {
          keys.some(focus.control);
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
      deps.commit(next, step(line.list, 'change'), line.index);
      focus.control(lineKey(line.list, line.index, `flip:${field}`));
    },
  };
  /** Take `line` to place `to` of its list, a place at a time as the plan moves a row, in one step. */
  const dropLine = (line: LineView, to: number): void => {
    const by = to > line.index ? 1 : -1;
    let next = plan();
    for (let at = line.index; at !== to; at += by)
      next = line.list === 'conditions' ? moveCondition(next, at, by) : moveTask(next, at, by);
    deps.commit(next, step(line.list, 'move'), to);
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
        if (slot !== undefined) deps.links.condition(slot, line, field);
      },
    },
    showOnMap: {
      words: words.shell,
      at: (line: LineView, field: string) => deps.marks.shower(line.stored(field)),
    },
  };
  const conditionList = createLineList(lineDeps);
  // A task's one part to add is its name.
  const taskList = createLineList({
    ...lineDeps,
    words: { ...lineWords, unshownTip: own.choices.nameAdd },
  });

  // ---------- adding a line ----------
  let adding: EditorDialog | null = null;
  /** What a new row reads off the map, and the script a new signal condition's signal was made in. */
  const defaults = (): { readonly row: RowDefaults; readonly made: ScriptDocument } => {
    const { script } = ctx.scope;
    const seat = deps.seat() ?? 0;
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
    const named = deps.names();
    const signals = deps.signals();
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
        focus.control(ADD_KEYS[list]);
      },
    });
  }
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
      notes[list].say(deps.refusal(change));
      focus.control(ADD_KEYS[list]);
      return;
    }
    const at = (list === 'conditions' ? change.plan.conditions : change.plan.tasks).length - 1;
    // A signal condition's signal, made for it, comes in the same step.
    const waits = list === 'conditions' && kind === 'signalRaised';
    deps.commit(
      change.plan,
      list === 'conditions' ? 'conditionAdd' : 'taskAdd',
      at,
      waits ? made : undefined,
    );
    focus.line(list, at, true);
  }
  /** Under a list, where its next line goes: what the list refused, and the button that adds a line, as
   *  „Dodaj gracza” adds a player, which stays in view while the list runs past the column. */
  const addRow = (list: LineList, text: string): HTMLElement => {
    const row = element('div', 'editor-plan__add');
    const control = button('on-button on-button--primary', GLYPH.plus);
    control.append(text);
    control.dataset.focus = ADD_KEYS[list];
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

  return {
    conditions: [
      hintLine(own.conditions.hint),
      conditionList.element,
      conditionsEmpty,
      addRow('conditions', own.conditions.add),
    ],
    tasks: [hintLine(own.tasks.hint), taskList.element, tasksEmpty, addRow('actions', own.tasks.add)],
    show(current, read) {
      const conditionLines: LineView[] = conditionViews(current, read, deps.links);
      const taskLines: LineView[] = taskViews(current, read);
      conditionList.update(conditionLines);
      taskList.update(taskLines);
      setHidden(conditionsEmpty, conditionLines.length > 0);
      setHidden(tasksEmpty, taskLines.length > 0);
    },
    adding: () => adding,
    closeAdding,
  };
}
