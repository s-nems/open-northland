/**
 * A lane as the model holds it in memory: MAP-FORMAT.md lanes are unsigned, and the model keeps each
 * lane dense in the width fixed for its kind.
 */
type LaneArray = Uint8Array | Uint16Array | Uint32Array;

/**
 * The cells an edit changed in its lanes. It holds one value per changed cell and the changed
 * index runs, never a lane copy; `revert` and `apply` swap those values with the lane's, so each
 * call must follow the other, starting with `revert`. It writes into the array objects it saw: a
 * change that replaces a lane's array (resize, widening) restores that same object on revert, and
 * a lane whose length varies goes through an ordinary `Change`.
 */
interface LaneDiff {
  readonly bytes: number;
  apply(): void;
  revert(): void;
}

/**
 * Remembers each lane cell's value before the first write of one edit, such as a brush stroke over
 * many stamps; the edit runs between the history's `begin` and `end`, so no undo lands inside it.
 * `set` writes through the recorder; `keep` remembers a range that the caller then writes itself,
 * as a box recompute does. Until `finish` it holds, per touched page of a lane, the page's first
 * values and the marks of its touched cells, so a stroke costs the pages it reaches, not the lane, and
 * finishing walks them in index order without sorting.
 */
interface LaneRecorder {
  keep(lane: LaneArray, from: number, to: number): void;
  /** Throws a RangeError for a value that is not an integer the lane's width holds. */
  set(lane: LaneArray, index: number, value: number): void;
  /** The value `lane` held at `index` before the edit's first write there. */
  before(lane: LaneArray, index: number): number;
  /** The diff of the cells whose value differs from the remembered one, or null when none does. */
  finish(): LaneDiff | null;
}

const BITS_PER_BYTE = 8;
const BITS_PER_WORD = 32;
const WORD_SHIFT = 5;
const BIT_MASK = BITS_PER_WORD - 1;
/** A page holds `1 << PAGE_SHIFT` cells of a lane: a radius-12 stamp on a 650-cell row reaches a few. */
const PAGE_SHIFT = 12;
const PAGE_CELLS = 1 << PAGE_SHIFT;
const PAGE_MASK = PAGE_CELLS - 1;
const PAGE_WORDS = PAGE_CELLS / BITS_PER_WORD;

/** One page of a lane: `before` holds a touched cell's first value at its place in the page, and
 *  `touched` marks those cells. */
interface Page {
  readonly touched: Uint32Array;
  readonly before: LaneArray;
}

/** A lane's pages by their index, absent until the edit first touches one. */
type Tracker = (Page | undefined)[];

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
      tracker = [];
      trackers.set(lane, tracker);
    }
    return tracker;
  };
  const pageOf = (lane: LaneArray, tracker: Tracker, index: number): Page => {
    const at = index >>> PAGE_SHIFT;
    let page = tracker[at];
    if (page === undefined) {
      page = { touched: new Uint32Array(PAGE_WORDS), before: emptyLike(lane, PAGE_CELLS) };
      tracker[at] = page;
    }
    return page;
  };

  const keep = (lane: LaneArray, from: number, to: number): void => {
    if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to > lane.length || from > to)
      throw new RangeError(`lane recorder: range ${from}..${to} outside a lane of ${lane.length}`);
    const tracker = trackerOf(lane);
    let index = from;
    while (index < to) {
      const { touched, before } = pageOf(lane, tracker, index);
      const pageEnd = Math.min(to, (index | PAGE_MASK) + 1);
      for (; index < pageEnd; index += 1) {
        const cell = index & PAGE_MASK;
        const word = cell >>> WORD_SHIFT;
        const bit = 1 << (cell & BIT_MASK);
        const bits = touched[word] ?? 0;
        if ((bits & bit) !== 0) continue;
        touched[word] = bits | bit;
        before[cell] = lane[index] ?? 0;
      }
    }
  };

  return {
    keep,
    set(lane, index, value) {
      const max = 2 ** (lane.BYTES_PER_ELEMENT * BITS_PER_BYTE) - 1;
      if (!Number.isInteger(value) || value < 0 || value > max)
        throw new RangeError(`lane recorder: value ${value} outside 0..${max}`);
      keep(lane, index, index + 1);
      lane[index] = value;
    },
    before(lane, index) {
      const page = trackers.get(lane)?.[index >>> PAGE_SHIFT];
      const cell = index & PAGE_MASK;
      const kept =
        page !== undefined && ((page.touched[cell >>> WORD_SHIFT] ?? 0) & (1 << (cell & BIT_MASK))) !== 0;
      return (kept ? page.before[cell] : lane[index]) ?? 0;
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

function changedPart(lane: LaneArray, tracker: Tracker): LanePart | null {
  const runs: number[] = [];
  const values: number[] = [];
  let runEnd = -1;
  // A sparse array: the loop visits the touched pages alone, in ascending order.
  tracker.forEach((page, at) => {
    if (page === undefined) return;
    const { touched, before } = page;
    const pageStart = at << PAGE_SHIFT;
    for (let word = 0; word < PAGE_WORDS; word += 1) {
      const bits = touched[word] ?? 0;
      if (bits === 0) continue;
      for (let bit = 0; bit < BITS_PER_WORD; bit += 1) {
        if ((bits & (1 << bit)) === 0) continue;
        const cell = (word << WORD_SHIFT) | bit;
        const index = pageStart + cell;
        const value = before[cell] ?? 0;
        if (lane[index] === value) continue;
        if (index === runEnd) runs[runs.length - 1] = (runs[runs.length - 1] ?? 0) + 1;
        else runs.push(index, 1);
        runEnd = index + 1;
        values.push(value);
      }
    }
  });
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
  const flip = (wasApplied: boolean): void => {
    if (applied !== wasApplied) throw new Error('lane diff: apply and revert must alternate');
    applied = !applied;
  };
  let bytes = 0;
  for (const { runs, values } of parts) bytes += runs.byteLength + values.byteLength;
  return {
    bytes,
    apply() {
      flip(false);
      for (const { lane, runs, values } of parts) swapPart(lane, runs, values);
    },
    revert() {
      flip(true);
      for (let i = parts.length - 1; i >= 0; i -= 1) {
        const part = parts[i];
        if (part !== undefined) swapPart(part.lane, part.runs, part.values);
      }
    },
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
