import type { MissionDecodeWarning } from '@open-northland/data';
import type {
  GoalLine,
  Group,
  Place,
  ResultLine,
  SignalId,
  TributeId,
} from '@open-northland/data/map-format';
import { liftLine } from './lines.js';
import type { ScriptNames } from './names.js';
import { ScriptRegistry } from './registry.js';
import { LiftTally, type RawLineReason } from './report.js';

/** What an author's one line lifts over: the rules the script runs and the object numbers its buildings
 *  groups hold, which an animals slot reads as buildings. */
export interface EditedLineScript {
  readonly rules: number;
  readonly buildingNumbers: ReadonlySet<number>;
}

/** How many tokens a line's opcode reads, and how many the line holds. */
export interface TokenCount {
  readonly expected: number;
  readonly got: number;
}

/**
 * One line's tokens lifted alone: the typed line and the places, groups, signals and tributes it names,
 * each made anew under the ids a lifted script counts from (`p1`, `g1`, `sg3`, `tr2`), and a rule it
 * names as `r` and its run index; the count of tokens where the opcode reads another, its missing values
 * then 0 and its surplus left out. A line no typed form holds comes back raw with no things and why.
 */
export interface EditedLine {
  readonly line: GoalLine | ResultLine;
  readonly places: readonly Place[];
  readonly groups: readonly Group[];
  readonly signals: readonly { readonly id: SignalId; readonly slot: number }[];
  readonly tributes: readonly { readonly id: TributeId; readonly slot: number }[];
  readonly raw: RawLineReason | null;
  readonly counted: TokenCount | null;
}

/** The `goal` or `result` line of `tokens`, its first token the opcode, read as the game reads a line:
 *  its results ours among them. */
export function liftEditedLine(
  names: ScriptNames,
  key: 'goal' | 'result',
  tokens: readonly string[],
  script: EditedLineScript,
): EditedLine {
  const registry = new ScriptRegistry();
  const tally = new LiftTally();
  let counted: TokenCount | null = null;
  const context = {
    names,
    registry,
    tally,
    rules: script.rules,
    buildingNumbers: script.buildingNumbers,
    texts: () => undefined,
    results: 'game' as const,
    counted: ({ expected, got }: Extract<MissionDecodeWarning, { readonly expected: number }>) => {
      counted = { expected, got };
    },
  };
  const source = { key, values: [...tokens] };
  const line = key === 'goal' ? liftLine(context, 'goal', source) : liftLine(context, 'result', source);
  if (line.op !== 'raw') return { line, ...registry.listed(), raw: null, counted };
  return {
    line,
    places: [],
    groups: [],
    signals: [],
    tributes: [],
    raw: tally.lastRawReason() ?? 'unknownOpcode',
    counted: null,
  };
}
