import {
  combinedIndex,
  NO_SOLDIER_CAP,
  type PlanCondition,
  type PlanTask,
  planValue,
} from '@open-northland/editor/players';

/** What field `field` of `row` holds as its slot's popover reads it: one reference of a combined
 *  condition, a task's soldiers without a cap as the number that says so, else
 *  the field. */
export function heldValue(row: PlanCondition | PlanTask, field: string): unknown {
  const joined = combinedIndex(field);
  if (joined !== null) return row.kind === 'combined' ? row.conditions[joined] : undefined;
  if (field === 'max' && (row.kind === 'defend' || row.kind === 'attack'))
    return row.soldiers.max ?? NO_SOLDIER_CAP;
  return planValue(row, field);
}
