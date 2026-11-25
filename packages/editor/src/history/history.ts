export type StageId = 'terrain' | 'objects' | 'players' | 'rules' | 'texts' | 'check';

/** A sub-map id as FORMAT.md "Identifiers" forms it. */
export type SubMapId = `s${number}`;

/** A step's name: a key of the app's editor catalogue and the values its template fills in. */
export interface StepName {
  readonly key: string;
  readonly params: Readonly<Record<string, string | number>>;
}

/**
 * One edit of the map. It is already in effect when it is recorded: the history calls `revert` to
 * undo it and `apply` to redo it, always alternately. `bytes` is what the edit keeps in memory.
 */
export interface Change {
  readonly stage: StageId;
  readonly subMap: SubMapId | null;
  readonly name: StepName;
  apply(): void;
  revert(): void;
  readonly bytes: number;
}

/** What the shell shows of a step: the tooltip, the toast and the stage to open. */
export interface StepInfo {
  readonly name: StepName;
  readonly stage: StageId;
  readonly subMap: SubMapId | null;
}

export interface HistoryLimits {
  readonly maxSteps: number;
  readonly maxBytes: number;
}

const BYTES_PER_MIB = 1024 * 1024;
/** Editor design values (UI.md "Undo"): the deepest history and the memory its changes may hold. */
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
  begin(name: StepName): void;
  end(): void;
  /** Reverts the newest step and returns it, or null when nothing is left to undo. */
  undo(): StepInfo | null;
  /** Reapplies the newest undone step and returns it, or null when nothing is left to redo. */
  redo(): StepInfo | null;
  readonly nextUndo: StepInfo | null;
  readonly nextRedo: StepInfo | null;
}

interface Step {
  readonly info: StepInfo;
  readonly changes: readonly Change[];
  readonly bytes: number;
}

interface OpenGroup {
  readonly name: StepName;
  readonly changes: Change[];
  bytes: number;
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

  const trim = (): void => {
    while (done.length > 1 && (done.length > limits.maxSteps || doneBytes > limits.maxBytes)) {
      const oldest = done.shift();
      if (oldest !== undefined) doneBytes -= oldest.bytes;
    }
  };

  const push = (name: StepName, changes: readonly Change[], bytes: number): void => {
    const first = changes[0];
    if (first === undefined) return;
    done.push({ info: { name, stage: first.stage, subMap: first.subMap }, changes, bytes });
    doneBytes += bytes;
    trim();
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
      open = { name, changes: [], bytes: 0 };
    },
    end() {
      if (open === null) throw new Error('history: end without begin');
      const group = open;
      open = null;
      push(group.name, group.changes, group.bytes);
    },
    undo() {
      assertClosed('undo');
      const step = done.pop();
      if (step === undefined) return null;
      for (let i = step.changes.length - 1; i >= 0; i -= 1) step.changes[i]?.revert();
      doneBytes -= step.bytes;
      undone.push(step);
      return step.info;
    },
    redo() {
      assertClosed('redo');
      const step = undone.pop();
      if (step === undefined) return null;
      for (const change of step.changes) change.apply();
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
  };
}
