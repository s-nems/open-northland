import type { SubMapId } from '@open-northland/data';
import type { CatalogueText, StageId } from '../model/index.js';

/**
 * One edit of the map. It is already in effect when it is recorded: the history calls `revert` to
 * undo it and `apply` to redo it, always alternately. `bytes` is what the edit keeps in memory.
 */
export interface Change {
  readonly stage: StageId;
  readonly subMap: SubMapId | null;
  readonly name: CatalogueText;
  apply(): void;
  revert(): void;
  readonly bytes: number;
}

/** What the shell shows of a step: the tooltip, the toast and the stage to open. */
export interface StepInfo {
  readonly name: CatalogueText;
  readonly stage: StageId;
  readonly subMap: SubMapId | null;
}

interface HistoryLimits {
  readonly maxSteps: number;
  readonly maxBytes: number;
}

const BYTES_PER_MIB = 1024 * 1024;
/** Editor design values: the deepest history and the memory its changes may hold. */
const UNDO_LIMITS: HistoryLimits = { maxSteps: 200, maxBytes: 256 * BYTES_PER_MIB };

/**
 * One undo history per map across stages and sub-maps. A change recorded outside `begin`/`end` is a
 * step of its own; between them every change joins one step under the name `begin` gave, so a
 * stroke or a dialog undoes at once. A step takes the stage and sub-map of its first change; a group
 * that recorded nothing leaves no step. A stroke begins on pointer down and ends on pointer up; the
 * caller ends a group in `finally`, so an exception inside it still leaves its changes as one step.
 * While a group is open nothing can be undone or redone and `nextUndo`/`nextRedo` are null.
 */
export interface History {
  record(change: Change): void;
  begin(name: CatalogueText): void;
  /** Closes the open group as one step, under `name` where given in place of the name `begin` gave, as
   *  a stroke is named by what it came to. */
  end(name?: CatalogueText): void;
  /** Closes the open group taking back every change it recorded, newest first: no step is left, and the
   *  redo steps stand as before it. */
  cancel(): void;
  /** Reverts the newest step and returns it, or null when nothing is left to undo. */
  undo(): StepInfo | null;
  /** Reapplies the newest undone step and returns it, or null when nothing is left to redo. */
  redo(): StepInfo | null;
  readonly nextUndo: StepInfo | null;
  readonly nextRedo: StepInfo | null;
  /** Names the documents' state the history stands at: an undo and its redo give an earlier token
   *  back, every other step and an open group a token of its own. */
  readonly state: object;
  /** How many undos or redos lead from the state the history stands at to `state`; null when no walk
   *  along the history reaches it, as while a group is open, after a step that dropped the redos
   *  leading there, or past the limit that dropped it. */
  stepsTo(state: object): number | null;
  /** How many undos alone lead back to `state`; null when it lies on the redo side, past the limit,
   *  on a dropped redo, or while a group is open. */
  undosTo(state: object): number | null;
}

interface Step {
  readonly info: StepInfo;
  readonly changes: readonly Change[];
  readonly bytes: number;
}

interface OpenGroup {
  readonly name: CatalogueText;
  readonly changes: Change[];
  bytes: number;
  /** The redo steps as the group began, which its first change drops and a cancel gives back. */
  readonly redos: readonly Step[];
}

/**
 * Past either limit the oldest step leaves first. The newest step always stays, even alone over the
 * byte budget, so the edit just made can be undone.
 */
export function createHistory(limits: HistoryLimits = UNDO_LIMITS): History {
  const done: Step[] = [];
  const undone: Step[] = [];
  let open: OpenGroup | null = null;
  let doneBytes = 0;
  /** The state before the oldest step kept: the opening one, or the one the oldest step that left
   *  made. */
  let before: object = {};

  const trim = (): void => {
    while (done.length > 1 && (done.length > limits.maxSteps || doneBytes > limits.maxBytes)) {
      const oldest = done.shift();
      if (oldest === undefined) continue;
      doneBytes -= oldest.bytes;
      before = oldest;
    }
  };

  const push = (name: CatalogueText, changes: readonly Change[], bytes: number): void => {
    const first = changes[0];
    if (first === undefined) return;
    done.push({ info: { name, stage: first.stage, subMap: first.subMap }, changes, bytes });
    doneBytes += bytes;
    trim();
  };

  const undosTo = (state: object): number | null => {
    if (open !== null) return null;
    // Each undo reaches the step below the newest done, the last one the state before them all.
    for (let at = done.length; at >= 0; at -= 1) {
      if ((at === 0 ? before : done[at - 1]) === state) return done.length - at;
    }
    return null;
  };

  const assertClosed = (action: string): void => {
    if (open !== null) throw new Error(`history: ${action} while step "${open.name.key}" is open`);
  };

  return {
    record(change) {
      undone.length = 0;
      if (open === null) {
        push(change.name, [change], change.bytes);
        return;
      }
      open.changes.push(change);
      open.bytes += change.bytes;
    },
    begin(name) {
      assertClosed('begin');
      open = { name, changes: [], bytes: 0, redos: [...undone] };
    },
    end(name) {
      if (open === null) throw new Error('history: end without begin');
      const group = open;
      open = null;
      push(name ?? group.name, group.changes, group.bytes);
    },
    cancel() {
      if (open === null) throw new Error('history: cancel without begin');
      const group = open;
      open = null;
      replay([...group.changes].reverse(), 'revert');
      undone.splice(0, undone.length, ...group.redos);
    },
    undo() {
      assertClosed('undo');
      const step = done[done.length - 1];
      if (step === undefined) return null;
      replay([...step.changes].reverse(), 'revert');
      done.pop();
      doneBytes -= step.bytes;
      undone.push(step);
      return step.info;
    },
    redo() {
      assertClosed('redo');
      const step = undone[undone.length - 1];
      if (step === undefined) return null;
      replay(step.changes, 'apply');
      undone.pop();
      done.push(step);
      doneBytes += step.bytes;
      return step.info;
    },
    get nextUndo() {
      return open === null ? (done[done.length - 1]?.info ?? null) : null;
    },
    get nextRedo() {
      return open === null ? (undone[undone.length - 1]?.info ?? null) : null;
    },
    get state() {
      return open ?? done[done.length - 1] ?? before;
    },
    stepsTo(state) {
      const undos = undosTo(state);
      if (undos !== null || open !== null) return undos;
      // Each redo reaches the newest undone step.
      for (let at = undone.length - 1; at >= 0; at -= 1) {
        if (undone[at] === state) return undone.length - at;
      }
      return null;
    },
    undosTo,
  };
}

/**
 * Reverts or reapplies `changes` in order. When one throws, those already run are run back and the
 * error goes on, so the map and the step stay as they were.
 */
function replay(changes: readonly Change[], run: 'apply' | 'revert'): void {
  const back = run === 'apply' ? 'revert' : 'apply';
  let ran = 0;
  try {
    for (const change of changes) {
      change[run]();
      ran += 1;
    }
  } catch (error) {
    for (let i = ran - 1; i >= 0; i -= 1) changes[i]?.[back]();
    throw error;
  }
}
