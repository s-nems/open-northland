/** A lane as the model holds it in memory: FORMAT.md lanes are unsigned. */
export type LaneArray = Uint8Array | Uint16Array | Uint32Array;

/**
 * The cells an edit changed in its lanes. It holds one value per changed cell and the changed
 * index runs, never a lane copy; `revert` and `apply` swap those values with the lane's, so each
 * call must follow the other, starting with `revert`.
 */
export interface LaneDiff {
  readonly bytes: number;
  apply(): void;
  revert(): void;
}

/**
 * Remembers each lane cell's value before the first write of one edit, such as a brush stroke over
 * many stamps. `set` writes through the recorder; `keep` remembers a range that the caller then
 * writes itself, as a box recompute does. Until `finish` it holds a lane-sized copy of every lane
 * it touched, so finishing walks the touched cells in index order without sorting.
 */
export interface LaneRecorder {
  keep(lane: LaneArray, from: number, to: number): void;
  set(lane: LaneArray, index: number, value: number): void;
  /** The diff of the cells whose value differs from the remembered one, or null when none does. */
  finish(): LaneDiff | null;
}

const BITS_PER_WORD = 32;
const WORD_SHIFT = 5;
const BIT_MASK = BITS_PER_WORD - 1;

/** `before` holds a touched cell's first value at its own index; `touched` marks those cells. */
interface Tracker {
  readonly touched: Uint32Array;
  readonly before: LaneArray;
}

/** One lane's share of a diff: `runs` holds `start, length` pairs in ascending index order. */
interface LanePart {
  readonly lane: LaneArray;
  readonly runs: Uint32Array;
  readonly values: LaneArray;
}

export function recordLanes(): LaneRecorder {
  const trackers = new Map<LaneArray, Tracker>();
  let finished = false;

  const trackerOf = (lane: LaneArray): Tracker => {
    if (finished) throw new Error('lane recorder: used after finish');
    let tracker = trackers.get(lane);
    if (tracker === undefined) {
      const touched = new Uint32Array(Math.ceil(lane.length / BITS_PER_WORD));
      tracker = { touched, before: emptyLike(lane, lane.length) };
      trackers.set(lane, tracker);
    }
    return tracker;
  };

  const keep = (lane: LaneArray, from: number, to: number): void => {
    if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to > lane.length || from > to)
      throw new RangeError(`lane recorder: range ${from}..${to} outside a lane of ${lane.length}`);
    const { touched, before } = trackerOf(lane);
    for (let index = from; index < to; index += 1) {
      const word = index >>> WORD_SHIFT;
      const bit = 1 << (index & BIT_MASK);
      const bits = touched[word] ?? 0;
      if ((bits & bit) !== 0) continue;
      touched[word] = bits | bit;
      before[index] = lane[index] ?? 0;
    }
  };

  return {
    keep,
    set(lane, index, value) {
      keep(lane, index, index + 1);
      lane[index] = value;
    },
    finish() {
      if (finished) throw new Error('lane recorder: finished twice');
      finished = true;
      const parts: LanePart[] = [];
      for (const [lane, tracker] of trackers) {
        const part = changedPart(lane, tracker);
        if (part !== null) parts.push(part);
      }
      trackers.clear();
      return parts.length === 0 ? null : laneDiff(parts);
    },
  };
}

function changedPart(lane: LaneArray, { touched, before }: Tracker): LanePart | null {
  const runs: number[] = [];
  const values: number[] = [];
  let runEnd = -1;
  for (let word = 0; word < touched.length; word += 1) {
    const bits = touched[word] ?? 0;
    if (bits === 0) continue;
    for (let bit = 0; bit < BITS_PER_WORD; bit += 1) {
      if ((bits & (1 << bit)) === 0) continue;
      const index = (word << WORD_SHIFT) | bit;
      const value = before[index] ?? 0;
      if (lane[index] === value) continue;
      if (index === runEnd) runs[runs.length - 1] = (runs[runs.length - 1] ?? 0) + 1;
      else runs.push(index, 1);
      runEnd = index + 1;
      values.push(value);
    }
  }
  if (values.length === 0) return null;
  const stored = emptyLike(lane, values.length);
  stored.set(values);
  return { lane, runs: Uint32Array.from(runs), values: stored };
}

function emptyLike(lane: LaneArray, length: number): LaneArray {
  if (lane instanceof Uint8Array) return new Uint8Array(length);
  if (lane instanceof Uint16Array) return new Uint16Array(length);
  return new Uint32Array(length);
}

function laneDiff(parts: readonly LanePart[]): LaneDiff {
  let applied = true;
  const swap = (expectApplied: boolean): void => {
    if (applied !== expectApplied) throw new Error('lane diff: apply and revert must alternate');
    for (const { lane, runs, values } of parts) swapPart(lane, runs, values);
    applied = !applied;
  };
  let bytes = 0;
  for (const { runs, values } of parts) bytes += runs.byteLength + values.byteLength;
  return {
    bytes,
    apply: () => swap(false),
    revert: () => swap(true),
  };
}

function swapPart(lane: LaneArray, runs: Uint32Array, values: LaneArray): void {
  let k = 0;
  for (let r = 0; r < runs.length; r += 2) {
    const start = runs[r] ?? 0;
    const end = start + (runs[r + 1] ?? 0);
    for (let index = start; index < end; index += 1) {
      const held = lane[index] ?? 0;
      lane[index] = values[k] ?? 0;
      values[k] = held;
      k += 1;
    }
  }
}
