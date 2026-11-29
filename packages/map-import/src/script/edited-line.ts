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
import { LiftTally } from './report.js';

/** What an author's one line lifts over: the rules the script runs and the object numbers its buildings
 *  groups hold, which an animals slot reads as buildings. */
export interface EditedLineScript {
  readonly rules: number;
  readonly buildingNumbers: ReadonlySet<number>;
}

/**
 * One line's tokens lifted alone: the typed line and the places, groups, signals and tributes it names,
 * each made anew under the ids a lifted script counts from (`p1`, `g1`, `sg3`, `tr2`), and a rule it
 * names as `r` and its run index. A line no typed form holds comes back raw with no things.
 */
export interface EditedLine {
  readonly line: GoalLine | ResultLine;
  readonly places: readonly Place[];
  readonly groups: readonly Group[];
  readonly signals: readonly { readonly id: SignalId; readonly slot: number }[];
  readonly tributes: readonly { readonly id: TributeId; readonly slot: number }[];
}

/** The `goal` or `result` line of `tokens`, its first token the opcode, as a conversion lifts it. */
export function liftEditedLine(
  names: ScriptNames,
  key: 'goal' | 'result',
  tokens: readonly string[],
  script: EditedLineScript,
): EditedLine {
  const registry = new ScriptRegistry();
  const context = {
    names,
    registry,
    tally: new LiftTally(),
    rules: script.rules,
    buildingNumbers: script.buildingNumbers,
    texts: () => undefined,
  };
  const source = { key, values: [...tokens] };
  const line = key === 'goal' ? liftLine(context, 'goal', source) : liftLine(context, 'result', source);
  return line.op === 'raw'
    ? { line, places: [], groups: [], signals: [], tributes: [] }
    : { line, ...registry.listed() };
}
