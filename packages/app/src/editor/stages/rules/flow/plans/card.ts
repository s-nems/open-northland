import type { Seat } from '@open-northland/data';
import { TASK_KINDS } from '@open-northland/editor/players';
import { HUB_LINKS, type PlanCard, type PlanRow, type TaskCounts } from '@open-northland/editor/rules';
import type { AiTask, ConditionRef } from '@open-northland/map-format';
import {
  button,
  element,
  setAttribute,
  setStyleVar,
  setTip,
  write,
} from '../../../../../hud/dom/parts/dom.js';
import { countText, formatMessage } from '../../../../../i18n/index.js';
import type { CardSource } from '../card.js';
import { PLAN_TASK_LINES, type PlanMetrics, type PlanPlace, tasksListed } from './band.js';

/** What a plan card reads beyond the plan itself. */
export interface PlanCardSource extends Pick<CardSource, 'words' | 'tag' | 'seatChip'> {
  /** „gracz 2 (czerwony)” */
  seatText(seat: Seat): string;
  /** The condition of `row` of `seat`'s plan, as the Players stage phrases it. */
  condition(seat: Seat, row: PlanRow): string;
  /** Task `at` of `seat`'s plan: what it does on its line, and its whole sentence. */
  task(seat: Seat, at: number): { readonly line: string; readonly sentence: string };
  /** The tasks of `seat`'s plan, which a task line's place indexes; undefined for a seat without one. */
  tasks(seat: Seat): readonly AiTask[] | undefined;
}

/** „18 × obrona, 2 × posiłki” */
export function tasksText(source: Pick<PlanCardSource, 'words'>, counts: TaskCounts): string {
  const { plans } = source.words.flow;
  return TASK_KINDS.flatMap((kind) => {
    const count = counts[kind];
    return count === undefined ? [] : [formatMessage(plans.task, { count, task: plans.tasks[kind] })];
  }).join(source.words.vocabulary.values.list);
}

function seatDot(source: PlanCardSource, seat: Seat): HTMLElement {
  const dot = element('i', 'editor-flow__seat');
  const colours = source.seatChip(seat);
  if (colours !== undefined) setStyleVar(dot, '--editor-seat', colours.fill);
  return dot;
}

/** The lines of the tasks at `places` of `seat`'s plan under one heading, `ref` naming its row: one
 *  per task up to `PLAN_TASK_LINES`, past it „+N” for the rest. Each carries `data-task`, the place of
 *  its task in the plan's list or, on „+N”, of the first task it hides. */
function taskLines(
  source: PlanCardSource,
  seat: Seat,
  ref: ConditionRef | null,
  places: readonly number[],
): HTMLElement[] {
  const listed = tasksListed(places.length);
  const line = (className: string, at: number): HTMLElement => {
    const node = button(`editor-flow__plan-line ${className}`);
    node.dataset.task = String(at);
    if (ref !== null) node.dataset.condition = ref;
    return node;
  };
  const lines = places.slice(0, listed).map((at) => {
    const node = line('editor-flow__plan-task', at);
    const text = element('span', 'editor-flow__plan-deed');
    const read = source.task(seat, at);
    write(text, read.line);
    setTip(node, read.sentence);
    node.append(text);
    return node;
  });
  const hidden = places[listed];
  if (places.length > PLAN_TASK_LINES && hidden !== undefined) {
    const { plans } = source.words.flow;
    const more = line('editor-flow__plan-more', hidden);
    write(more, formatMessage(plans.more, { count: places.length - listed }));
    setTip(more, plans.moreTasks);
    lines.push(more);
  }
  return lines;
}

/** A plan card at `place`, its lines `metrics` apart: at the full level its seat, its standing tasks
 *  and its rows, each with its tasks under it, the rows past `place.listed` behind the fold, which
 *  `unfolded` opens; at the compact level its seat and its count of rows on one line. Its root carries
 *  `data-plan`, each row `data-condition`. */
export function planCardView(
  source: PlanCardSource,
  card: PlanCard,
  place: PlanPlace,
  metrics: PlanMetrics,
  compact: boolean,
  unfolded: boolean,
): HTMLElement {
  const { plans } = source.words.flow;
  const root = compact
    ? button('editor-flow__plan editor-flow__plan--compact')
    : element('div', 'editor-flow__plan');
  root.dataset.plan = String(card.seat);
  // The band places the rows by these, which the stylesheet draws the lines at.
  setStyleVar(root, '--editor-flow-plan-line', `${metrics.line}px`);
  setStyleVar(root, '--editor-flow-plan-inset', `${metrics.inset}px`);
  const colours = source.seatChip(card.seat);
  if (colours !== undefined) setStyleVar(root, '--editor-seat', colours.fill);
  root.style.left = `${place.rect.x}px`;
  root.style.top = `${place.rect.y}px`;
  root.style.width = `${place.rect.w}px`;
  root.style.height = `${place.rect.h}px`;
  const name = element('b', 'editor-flow__plan-name');
  write(name, source.seatText(card.seat));

  if (compact) {
    const count = element('span', 'editor-flow__plan-count');
    write(count, String(card.rows.length));
    root.append(seatDot(source, card.seat), name, count);
    setTip(root, `${source.seatText(card.seat)}\n${countText(plans.rows, card.rows.length, source.tag)}`);
    return root;
  }

  const head = button('editor-flow__plan-line editor-flow__plan-head');
  head.append(seatDot(source, card.seat), name);
  setTip(head, plans.open);
  root.append(head);
  if (place.standing) {
    const standing = element('span', 'editor-flow__plan-line editor-flow__plan-standing');
    write(standing, formatMessage(plans.standing, { tasks: tasksText(source, card.standing) }));
    root.append(standing, ...taskLines(source, card.seat, null, card.standingAt));
  }
  for (const row of card.rows.slice(0, place.listed)) {
    const line = button('editor-flow__plan-line editor-flow__plan-row');
    line.dataset.condition = row.ref;
    const when = element('span', 'editor-flow__plan-when');
    const sentence = source.condition(card.seat, row);
    write(when, sentence);
    const tasks = element('span', 'editor-flow__plan-tasks');
    const counts = tasksText(source, row.tasks);
    write(tasks, counts);
    line.append(tasks, when);
    setTip(line, `${counts}\n${sentence}`);
    if (row.raisedBy.length > HUB_LINKS) {
      const hub = element('span', 'editor-flow__hub');
      hub.dataset.kind = 'plan';
      write(hub, String(row.raisedBy.length));
      setTip(hub, countText(plans.raisers, row.raisedBy.length, source.tag));
      line.append(hub);
    }
    root.append(line, ...taskLines(source, card.seat, row.ref, row.taskAt));
  }
  if (place.folds) {
    const fold = button('editor-flow__plan-line editor-flow__plan-fold');
    const hidden = card.rows.length - place.listed;
    // Open, the fold folds the rows back: a sign, which needs no words.
    write(fold, unfolded ? '−' : formatMessage(plans.more, { count: hidden }));
    setAttribute(fold, 'aria-expanded', String(unfolded));
    if (!unfolded) setTip(fold, plans.moreTip);
    root.append(fold);
  }
  return root;
}
