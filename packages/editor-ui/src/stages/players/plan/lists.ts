import { SOLDIER_PROFESSION } from '@open-northland/data';
import { figureOfPair } from '@open-northland/editor/objects';
import {
  addCondition,
  addTask,
  blankCondition,
  blankTask,
  CONDITION_KINDS,
  type ConditionKind,
  freeConditionId,
  moveCondition,
  moveTask,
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
import { GAP, planConditionSentence, planTaskSentence, sentenceText } from '@open-northland/editor/rules';
import { formatMessage } from '@open-northland/i18n';
import { type ComputerSeat, conditionRef, type ScriptDocument } from '@open-northland/map-format';
import { GLYPH } from '@open-northland/ui/icons';
import { button, element, setHidden, setTip, write } from '@open-northland/ui/parts/dom';
import type { EditorDialog } from '../../../controls/dialog.js';
import { createNote, noteLine } from '../../../controls/note.js';
import type { Popover } from '../../../controls/popover.js';
import { choiceList } from '../../../rule-lines/choice-list.js';
import {
  createLineList,
  type LineActions,
  type LineWords,
  lineKey,
  OPTIONS_CONTROL,
  slotNoun,
} from '../../../rule-lines/line-view.js';
import type { LineList, LineView } from '../../../rule-lines/lines.js';
import { dialogList } from '../../rules/list/delete-dialog.js';
import { askFirst } from '../start-asks.js';
import type { PlanFocus } from './focus.js';
import {
  conditionViews,
  leadRef,
  type PlanLinks,
  type PlanReading,
  type PlanUser,
  taskViews,
  userName,
  userSentence,
  usersOf,
} from './rows.js';
import type { ShownPlan } from './shown.js';
import type { PlanSlotDeps, PlanSlots } from './slots/slots.js';
import type { PlanViewDeps } from './view.js';
import { openPlanWindow } from './window.js';

export const ADD_KEYS: Readonly<Record<LineList, string>> = {
  conditions: 'conditions:add',
  actions: 'actions:add',
};
/** The undo step of each edit of a line of either list. */
type RowEdit = 'remove' | 'move' | 'change';
/** The id an example condition reads while every slot is held. */
const FIRST_CONDITION = 'c0';
const ROW_STEPS: Readonly<Record<LineList, Readonly<Record<RowEdit, PlanStep>>>> = {
  conditions: { remove: 'conditionRemove', move: 'conditionMove', change: 'condition' },
  actions: { remove: 'taskRemove', move: 'taskMove', change: 'task' },
};

export interface PlanListsDeps
  extends Pick<PlanViewDeps, 'ctx' | 'reading' | 'choices' | 'marks' | 'scale' | 'openFlow'>,
    Pick<PlanSlotDeps, 'commit' | 'area' | 'frame'> {
  readonly shown: ShownPlan;
  readonly slots: PlanSlots;
  readonly links: PlanLinks;
  readonly focus: PlanFocus;
}

export interface PlanLists {
  readonly conditions: readonly HTMLElement[];
  readonly tasks: readonly HTMLElement[];
  show(current: ComputerSeat, read: PlanReading): void;
  adding(): EditorDialog | null;
  /** Close the window that adds a line, for a pick, which hands the keyboard on itself. */
  closeAdding(): void;
  /** The options a line opened, while they are open. */
  options(): Popover | null;
}

export function createPlanLists(deps: PlanListsDeps): PlanLists {
  const { ctx, reading, focus, shown } = deps;
  const { plan } = shown;
  const { words } = ctx;
  const own = words.players.plan;

  const lineWords: LineWords = {
    ...words.rules.opened,
    slots: own.slots,
    removeLine: own.removeRow,
  };
  const step = (list: LineList, kind: RowEdit): PlanStep => ROW_STEPS[list][kind];
  const kindAt = (list: LineList, index: number): string | undefined =>
    (list === 'conditions' ? plan().conditions[index] : plan().tasks[index])?.kind;
  const notes = { conditions: createNote(), actions: createNote() };
  const removeLine = (line: LineView): void => {
    const current = plan();
    const next =
      line.list === 'conditions' ? removeCondition(current, line.index) : removeTask(current, line.index);
    deps.commit(next, step(line.list, 'remove'), line.index);
    // The keyboard goes to the line before, else to the one that took the first's place, else to the
    // list's add button.
    const near = Math.max(0, line.index - 1);
    if (!focus.control(lineKey(line.list, near, 'remove'))) focus.control(ADD_KEYS[line.list]);
  };
  /** Ask before condition `line` goes, naming the other lines that use it, which keep an empty field. */
  const askToRemove = (line: LineView, users: readonly PlanUser[]): void => {
    const current = plan();
    const read = shown.planReading();
    const heading = element('h3', 'on-section');
    write(heading, own.usersTitle);
    const { delete: deletion } = words.rules.list;
    askFirst(ctx, deps.scale(), {
      title: own.removeCondition,
      subtitle: sentenceText(line.sentence, GAP),
      lines: [
        heading,
        dialogList(
          users,
          (user) => `${userName(current, user, read)}: ${userSentence(current, user, read)}`,
          deletion.andMore,
        ),
        noteLine(words.rules.things.deleting.keep),
        noteLine(deletion.undo),
      ],
      confirm: words.rules.things.delete,
      run: () => removeLine(line),
      back: () => {
        focus.control(lineKey(line.list, line.index, 'remove'));
      },
    });
  };
  const actions: LineActions = {
    remove(line) {
      const current = plan();
      const row = line.list === 'conditions' ? current.conditions[line.index] : undefined;
      const users =
        row === undefined
          ? []
          : usersOf(current, conditionRef(row)).filter(
              (user) => user.list !== line.list || user.index !== line.index,
            );
      if (users.length > 0) askToRemove(line, users);
      else removeLine(line);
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
        lineKey(line.list, line.index, OPTIONS_CONTROL),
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
          : setTaskField(current, line.index, field, !value, shown.people());
      deps.commit(next, step(line.list, 'change'), line.index);
      // A flip the line shows as an icon keeps the keyboard, one of its options goes back to their button.
      [`flip:${field}`, OPTIONS_CONTROL].some((control) =>
        focus.control(lineKey(line.list, line.index, control)),
      );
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
    menu: { frame: deps.frame, area: deps.area },
    handle: { label: own.handle, drop: dropLine },
    follow: {
      label: own.goCondition,
      run(line: LineView, field: string) {
        const row = line.list === 'conditions' ? plan().conditions[line.index] : plan().tasks[line.index];
        const ref = row === undefined ? undefined : leadRef(row, field);
        if (ref !== undefined) deps.links.condition(ref, line, field);
        return ref !== undefined;
      },
    },
    showOnMap: {
      words: words.shell,
      at: (line: LineView, field: string) => deps.marks.shower(line.stored(field)),
    },
  };
  const conditionList = createLineList(lineDeps);
  const taskList = createLineList(lineDeps);

  // ---------- adding a line ----------
  let adding: EditorDialog | null = null;
  /** What a new row reads off the map, and the script a new signal condition's signal was made in. */
  const defaults = (): { readonly row: RowDefaults; readonly made: ScriptDocument } => {
    const { script } = ctx.scope;
    const seat = shown.seat() ?? 0;
    const other = script.seats.find((entry) => entry.seat !== seat)?.seat ?? seat;
    const { people, seatTribe } = shown.people();
    // A soldier of the first class the seat's people has, else one without arms.
    const figure = deps.choices.soldiers
      .map(({ slug }) =>
        seatTribe === undefined
          ? undefined
          : figureOfPair({ tribe: seatTribe, job: slug }, seatTribe, people),
      )
      .find((made) => made !== undefined) ?? { profession: SOLDIER_PROFESSION };
    const good = deps.choices.goods[0]?.slug ?? '';
    const house = deps.choices.buildings[0]?.slug ?? '';
    const counter = reading.counters()[0]?.id ?? null;
    const waited = signalForCondition(script, plan());
    return {
      row: { seat, other, figure, good, house, signal: waited?.signal ?? null, counter },
      made: waited?.script ?? script,
    };
  };
  /** The window that adds a condition or a task: each kind by its name beside an example of its
   *  sentence. */
  function openAdding(list: LineList): void {
    const current = plan();
    const made = defaults().row;
    const named = shown.names();
    const example = (kind: ConditionKind | TaskKind): string => {
      if (list === 'actions')
        return sentenceText(
          planTaskSentence(blankTask(kind as TaskKind, made), current.seat, reading.context, named),
          GAP,
        );
      const id = freeConditionId(current) ?? FIRST_CONDITION;
      const first = current.conditions[0];
      const row = blankCondition(
        kind as ConditionKind,
        id,
        first === undefined ? id : conditionRef(first),
        made,
      );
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
        ? addCondition(current, kind as ConditionKind, row)
        : addTask(current, kind as TaskKind, row);
    if (!('plan' in change)) {
      notes[list].say(shown.refusal(change));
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
  /** Under a list, where its next line goes: what the list refused, the button that adds a line, as
   *  „Dodaj gracza” adds a player, and „Przebieg”, which stay in view while the list runs past the column. */
  const addRow = (list: LineList, text: string): HTMLElement => {
    const row = element('div', 'editor-plan__add');
    const control = button('on-button on-button--primary', GLYPH.plus);
    control.append(text);
    control.dataset.focus = ADD_KEYS[list];
    control.addEventListener('click', () => openAdding(list));
    const flow = button('on-button editor-plan__flow');
    write(flow, words.rules.flow.open);
    setTip(flow, words.rules.flow.openTip);
    flow.addEventListener('click', () => deps.openFlow(flow));
    const buttons = element('div', 'editor-plan__buttons');
    buttons.append(control, flow);
    row.append(notes[list].element, buttons);
    return row;
  };
  /** The one line an author needs about a list, over it. */
  const hintLine = (hint: string): HTMLElement => {
    const line = element('p', 'editor-note editor-plan__hint');
    write(line, hint);
    return line;
  };
  const conditionsEmpty = noteLine(own.conditions.empty);
  const tasksEmpty = noteLine(own.tasks.empty);

  return {
    options: () => conditionList.options() ?? taskList.options(),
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
