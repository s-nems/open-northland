import { type ComputerSeat, computerReferences } from '@open-northland/data/map-format';
import { weighted } from './fields.js';

/** Whole percent, the share a weight takes. */
const PERCENT = 100;

/** The rows of `plan` that name slot `slot`, by index: conditions that join it or count their delay
 *  from it, and tasks that wait for it. */
export function slotUsers(
  plan: ComputerSeat,
  slot: number,
): { readonly conditions: readonly number[]; readonly tasks: readonly number[] } {
  const conditions = plan.conditions.flatMap((row, at) =>
    (row.kind === 'combined' && row.conditions.includes(slot)) ||
    (row.kind === 'delayedChange' && row.of === slot)
      ? [at]
      : [],
  );
  const tasks = plan.tasks.flatMap((task, at) => (task.condition === slot ? [at] : []));
  return { conditions, tasks };
}

/** The share of the free soldiers each defending or attacking task takes while every one of them is
 *  active, in whole percent, by task index: its weight over theirs together. An inactive task takes
 *  none. */
export function soldierShares(plan: ComputerSeat): ReadonlyMap<number, number> {
  const tasks = plan.tasks.flatMap((task, index) =>
    weighted(task.kind) && 'weight' in task && task.inactive !== true ? [{ index, weight: task.weight }] : [],
  );
  const total = tasks.reduce((sum, task) => sum + task.weight, 0);
  if (total === 0) return new Map();
  return new Map(tasks.map(({ index, weight }) => [index, Math.round((weight * PERCENT) / total)]));
}

/** A field of the plan the author has not filled, or whose place was deleted: where it lies. */
export type EmptyField = readonly (string | number)[];

/** The fields of `plan` left unfilled, which keep the game from loading the map, in the plan's order. */
export function emptyPlanFields(plan: ComputerSeat): readonly EmptyField[] {
  return computerReferences(plan).flatMap((reference) => (reference.value === null ? [reference.path] : []));
}
