import {
  byCodepoint,
  type CallTree,
  displayName,
  type Frame,
  type FunctionCost,
  framesOf,
  nestedInSelf,
  subtreeCost,
  summarizeCallTree,
} from './profile.js';
import { formatLocation, resolveLocation, type SourceLocation } from './profile-location.js';

/**
 * Who a profile's cost belongs to, beyond the flat function tables: the schedule system each sample
 * ran under, and for one focused function the callers that asked for it. A flat profile names `get`
 * as the hottest function; this names the systems and call sites that call it so often.
 */

/** The simulation's per-system hook while the bench instrument is installed: each scheduled system
 *  function is the frame directly under it. */
const SYSTEM_HOOK = 'runHooked';
const OUTSIDE_SYSTEMS = '(outside systems)';
const NO_CALLER = '(top)';
/** A caller that spends at least this share of its own total inside the focused function is a
 *  wrapper (`tryGet` around `get`, a `cellOf` helper); the function that called it is the one asking. */
export const PASS_THROUGH_SHARE = 0.5;

interface Indexed {
  readonly frames: ReadonlyMap<number, Frame>;
  /** Per node, the system frame it ran under, absent outside the schedule. */
  readonly systemOf: ReadonlyMap<number, number>;
}

function indexTree(tree: CallTree): Indexed {
  const frames = framesOf(tree.nodes);
  const systemOf = new Map<number, number>();
  const stack: { readonly id: number; readonly system: number | null }[] = [...frames.values()]
    .filter((f) => f.parent === null)
    .map((f) => ({ id: f.node.id, system: null }));
  for (let entry = stack.pop(); entry !== undefined; entry = stack.pop()) {
    const frame = frames.get(entry.id);
    if (frame === undefined) continue;
    const parent = frame.parent === null ? undefined : frames.get(frame.parent);
    const system = parent?.node.callFrame.functionName === SYSTEM_HOOK ? entry.id : entry.system;
    if (system !== null) systemOf.set(entry.id, system);
    for (const child of frame.node.children ?? []) stack.push({ id: child, system });
  }
  return { frames, systemOf };
}

/** The system function's name (`plannerSystem`), or that name without its ending (`planner`). */
function namesSystem(functionName: string, wanted: string): boolean {
  return functionName === wanted || functionName === `${wanted}System`;
}

function subTree(tree: CallTree, ids: ReadonlySet<number>): CallTree {
  return {
    ...tree,
    nodes: tree.nodes.filter((node) => ids.has(node.id)),
    self: new Map([...tree.self].filter(([id]) => ids.has(id))),
  };
}

/** Node ids per system function, the same function under two schedule slots merged. */
function nodesBySystem(
  index: Indexed,
): ReadonlyMap<string, { readonly frame: Frame; readonly ids: Set<number> }> {
  const groups = new Map<string, { readonly frame: Frame; readonly ids: Set<number> }>();
  for (const [id, system] of index.systemOf) {
    const frame = index.frames.get(system);
    if (frame === undefined) continue;
    const group = groups.get(frame.key) ?? { frame, ids: new Set<number>() };
    group.ids.add(id);
    groups.set(frame.key, group);
  }
  return groups;
}

export interface SystemCost {
  readonly name: string;
  readonly location: string;
  /** The system's subtree, in the profile's unit. */
  readonly total: number;
  readonly totalPct: number;
  /** Inside the subtree, descending by self cost. */
  readonly functions: readonly FunctionCost[];
}

/** Every system's subtree cost and its own self table, heaviest system first. */
export function systemBreakdown(tree: CallTree): readonly SystemCost[] {
  const index = indexTree(tree);
  let whole = 0;
  for (const cost of tree.self.values()) whole += cost;
  const rows: SystemCost[] = [];
  for (const { frame, ids } of nodesBySystem(index).values()) {
    const summary = summarizeCallTree(subTree(tree, ids));
    const { url, lineNumber, columnNumber } = frame.node.callFrame;
    rows.push({
      name: displayName(frame.node.callFrame),
      location: formatLocation(resolveLocation(url, lineNumber, columnNumber)),
      total: summary.sampled,
      totalPct: whole === 0 ? 0 : (summary.sampled * tree.perUnit * 100) / whole,
      functions: summary.functions.filter((f) => f.self > 0),
    });
  }
  return rows.sort((a, b) => b.total - a.total || byCodepoint(a.name, b.name));
}

/** The part of the profile one system's subtree holds; throws naming the systems when none matches. */
export function narrowToSystem(tree: CallTree, wanted: string): CallTree {
  const index = indexTree(tree);
  const ids = new Set<number>();
  for (const [id, system] of index.systemOf) {
    const name = index.frames.get(system)?.node.callFrame.functionName ?? '';
    if (namesSystem(name, wanted)) ids.add(id);
  }
  if (ids.size === 0) {
    const names = systemBreakdown(tree).map((s) => s.name);
    throw new Error(`no system '${wanted}' in the profile; it ran ${names.join(', ')}`);
  }
  return subTree(tree, ids);
}

/** `ON_BENCH_PROFILE_FOCUS`: a function name, optionally `@` a part of its source path. */
export interface FocusSpec {
  readonly name: string;
  readonly file: string | null;
}

export function parseFocus(raw: string): FocusSpec {
  const at = raw.lastIndexOf('@');
  const name = (at === -1 ? raw : raw.slice(0, at)).trim();
  const file = at === -1 ? '' : raw.slice(at + 1).trim();
  if (name === '') throw new Error(`ON_BENCH_PROFILE_FOCUS names no function: '${raw}'`);
  return { name, file: file === '' ? null : file };
}

export interface CallerCost {
  readonly name: string;
  readonly location: string;
  /** The focused function's cost reached through this caller, in the profile's unit. */
  readonly cost: number;
  /** Of the focused function's total. */
  readonly pct: number;
}

export interface FocusAttribution {
  readonly spec: FocusSpec;
  /** Distinct functions (name and location) that matched. */
  readonly matched: readonly string[];
  /** Self plus callees, counted once per stack. */
  readonly total: number;
  readonly totalPct: number;
  readonly self: number;
  /** The frame directly above each call. */
  readonly byCaller: readonly CallerCost[];
  /** The first frame above each call that is not a pass-through wrapper (see {@link PASS_THROUGH_SHARE}),
   *  stopping at the system frame. */
  readonly byAsker: readonly CallerCost[];
  readonly bySystem: readonly CallerCost[];
}

/** The focused function's cost split by who called it. */
export function focusAttribution(tree: CallTree, spec: FocusSpec): FocusAttribution {
  const { frames, systemOf } = indexTree(tree);
  const totals = subtreeCost(frames, tree.self);
  const locations = new Map<string, SourceLocation>();
  const locationOf = (frame: Frame): SourceLocation => {
    let location = locations.get(frame.key);
    if (location === undefined) {
      const { url, lineNumber, columnNumber } = frame.node.callFrame;
      location = resolveLocation(url, lineNumber, columnNumber);
      locations.set(frame.key, location);
    }
    return location;
  };
  const isFocus = (frame: Frame): boolean =>
    displayName(frame.node.callFrame) === spec.name &&
    (spec.file === null || locationOf(frame).file.includes(spec.file));
  const parentOf = (frame: Frame): Frame | undefined =>
    frame.parent === null ? undefined : frames.get(frame.parent);

  // Each function's total, and the focused cost under it, both counted once per stack.
  const functionTotal = new Map<string, number>();
  const focusUnder = new Map<string, number>();
  const calls: Frame[] = [];
  const matched = new Set<string>();
  let whole = 0;
  let self = 0;
  for (const frame of frames.values()) {
    whole += tree.self.get(frame.node.id) ?? 0;
    if (!nestedInSelf(frames, frame)) {
      functionTotal.set(frame.key, (functionTotal.get(frame.key) ?? 0) + (totals.get(frame.node.id) ?? 0));
    }
    if (!isFocus(frame)) continue;
    self += tree.self.get(frame.node.id) ?? 0;
    matched.add(`${displayName(frame.node.callFrame)}  ${formatLocation(locationOf(frame))}`);
    let outermost = true;
    for (let up = parentOf(frame); up !== undefined; up = parentOf(up)) if (isFocus(up)) outermost = false;
    if (outermost) calls.push(frame);
  }
  let total = 0;
  for (const call of calls) {
    const cost = totals.get(call.node.id) ?? 0;
    total += cost;
    const seen = new Set<string>();
    for (let up = parentOf(call); up !== undefined; up = parentOf(up)) {
      if (seen.has(up.key)) continue;
      seen.add(up.key);
      focusUnder.set(up.key, (focusUnder.get(up.key) ?? 0) + cost);
    }
  }

  const isSystem = (frame: Frame): boolean => parentOf(frame)?.node.callFrame.functionName === SYSTEM_HOOK;
  const passesThrough = (frame: Frame): boolean => {
    const above = parentOf(frame);
    if (isSystem(frame) || above === undefined || parentOf(above) === undefined) return false;
    const frameTotal = functionTotal.get(frame.key) ?? 0;
    return frameTotal > 0 && (focusUnder.get(frame.key) ?? 0) / frameTotal >= PASS_THROUGH_SHARE;
  };
  const asker = (call: Frame): Frame | undefined => {
    let up = parentOf(call);
    while (up !== undefined && passesThrough(up)) up = parentOf(up);
    return up;
  };
  const systemFrame = (call: Frame): Frame | undefined => {
    const id = systemOf.get(call.node.id);
    return id === undefined ? undefined : frames.get(id);
  };

  const split = (pick: (call: Frame) => Frame | undefined, none: string): readonly CallerCost[] => {
    const rows = new Map<string, { name: string; location: string; cost: number }>();
    for (const call of calls) {
      const by = pick(call);
      const key = by?.key ?? none;
      const row = rows.get(key) ?? {
        name: by === undefined ? none : displayName(by.node.callFrame),
        location: by === undefined ? '' : formatLocation(locationOf(by)),
        cost: 0,
      };
      row.cost += totals.get(call.node.id) ?? 0;
      rows.set(key, row);
    }
    return [...rows.values()]
      .map((row) => ({
        name: row.name,
        location: row.location,
        cost: row.cost / tree.perUnit,
        pct: total === 0 ? 0 : (row.cost / total) * 100,
      }))
      .sort((a, b) => b.cost - a.cost || byCodepoint(a.name, b.name));
  };

  return {
    spec,
    matched: [...matched].sort(byCodepoint),
    total: total / tree.perUnit,
    totalPct: whole === 0 ? 0 : (total / whole) * 100,
    self: self / tree.perUnit,
    byCaller: split(parentOf, NO_CALLER),
    byAsker: split(asker, NO_CALLER),
    bySystem: split(systemFrame, OUTSIDE_SYSTEMS),
  };
}
