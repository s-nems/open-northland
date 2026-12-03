import type { History } from '@open-northland/editor/history';

/** The history states on either side of an undo step. */
export interface StepStates {
  readonly before: object;
  readonly after: object;
}

/**
 * Whether the step on `states` still stands in `history`. Standing, the state before it lies one undo
 * further than the state after it; undone, one redo nearer. With only the state after it reachable, the
 * one before fell past the history's limit; with only the one before, a later step dropped its redo.
 * Null when the history reaches neither.
 */
export function stepStands(history: History, states: StepStates): boolean | null {
  const after = history.stepsTo(states.after);
  const before = history.stepsTo(states.before);
  if (after !== null && before !== null) return before === after + 1;
  if (after !== null) return true;
  if (before !== null) return false;
  return null;
}
