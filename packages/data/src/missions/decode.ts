import type { MapScriptLine } from '../schema/maps/script.js';
import {
  MISSION_GOALS,
  MISSION_RESULTS,
  type OpcodeRow,
  type OriginalGoal,
  type OriginalResult,
  type OwnResultParams,
  UNKNOWN_OPCODE_INDEX,
} from './opcodes.js';
import { MISSION_PARAMS, type MissionPoint } from './params.js';

/** What a line lost on the way in. The caller adds the map, mission index, and line it came from. */
export type MissionDecodeWarning =
  | { readonly reason: 'unknownOpcode'; readonly opcode: string }
  | {
      readonly reason: 'missingTokens' | 'surplusTokens';
      readonly opcode: string;
      readonly expected: number;
      readonly got: number;
    };

export type MissionWarn = (warning: MissionDecodeWarning) => void;

/** An opcode table, non-empty so its index 0 is the fallback every unmatched name resolves to. */
type OpcodeTable = readonly [OpcodeRow, ...OpcodeRow[]];

/** Missing numeric tokens become zero and surplus tokens are dropped; original behavior is unconfirmed. */
function decodeArgs(row: OpcodeRow, values: readonly string[], warn?: MissionWarn): Record<string, unknown> {
  const [opcode, ...params] = row;
  const args: Record<string, unknown> = {};
  let at = 1;
  for (const kind of params) {
    const param = MISSION_PARAMS[kind];
    args[param.field] = param.decode(values.slice(at, at + param.tokens));
    at += param.tokens;
  }
  const expected = at - 1;
  const got = values.length - 1;
  if (got !== expected) {
    warn?.({ reason: got < expected ? 'missingTokens' : 'surplusTokens', opcode, expected, got });
  }
  return args;
}

type Args = Readonly<Record<string, unknown>>;

/** What the original reads out of a sentinel value of a result's parameters. */
const OWN_PARAMS: { readonly [N in keyof OwnResultParams]: (args: Args) => OwnResultParams[N] } = {
  ExploreArea: ({ point, range }) => {
    const { hx, hy } = point as MissionPoint;
    return { wholeMap: hx === 0 || hy === 0 || range === 0 };
  },
  SetGuiMarker: ({ point }) => {
    const { hx, hy } = point as MissionPoint;
    return { clear: hx === 0 && hy === 0 };
  },
};

/** Case and whitespace normalization follows corpus variants; index-zero fallback remains an approximation. */
function decoder<Op>(rows: OpcodeTable): (line: MapScriptLine, warn?: MissionWarn) => Op {
  const byName = new Map(rows.map((row) => [row[0].toLowerCase(), row]));
  const unknown = rows[UNKNOWN_OPCODE_INDEX];
  const own: Readonly<Record<string, ((args: Args) => object) | undefined>> = OWN_PARAMS;
  return (line, warn) => {
    const name = line.values[0] ?? '';
    const row = byName.get(name.trim().toLowerCase());
    if (row === undefined) warn?.({ reason: 'unknownOpcode', opcode: name });
    const matched = row ?? unknown;
    const args = row === undefined ? {} : decodeArgs(matched, line.values, warn);
    // The table drives the shape, so the built object is asserted into the union it describes.
    return { opcode: matched[0], ...args, ...own[matched[0]]?.(args) } as Op;
  };
}

/**
 * One `goal "<Name>" args...` line of an original script as the original reads it: its goal, or `True`
 * with a warning when the name matches none. Only a conversion reads lines this way.
 */
export const decodeOriginalGoal = decoder<OriginalGoal>(MISSION_GOALS);

/** As {@link decodeOriginalGoal} for a `result` line: its result, or `None` for an unmatched name. */
export const decodeOriginalResult = decoder<OriginalResult>(MISSION_RESULTS);
