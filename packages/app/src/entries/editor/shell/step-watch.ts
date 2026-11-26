import type { History, StepInfo } from '@open-northland/editor/history';

/** The documents a stage reads as they stood before the last step, which tell what an undo or redo of
 *  it changed. */
export interface StepWatch<Documents> {
  /** Call on every change of the documents `read` gives. */
  heard(): void;
  before(): Documents;
}

/**
 * A watch over the documents `read` gives. A step's changes reach the model before the history records
 * the step, so a change heard once the history moved on begins the next step.
 */
export function createStepWatch<Documents>(read: () => Documents, history: History): StepWatch<Documents> {
  let before = read();
  let now = before;
  let mark: readonly [StepInfo | null, StepInfo | null] = [history.nextUndo, history.nextRedo];
  return {
    heard(): void {
      if (mark[0] !== history.nextUndo || mark[1] !== history.nextRedo) {
        before = now;
        mark = [history.nextUndo, history.nextRedo];
      }
      now = read();
    },
    before: () => before,
  };
}
