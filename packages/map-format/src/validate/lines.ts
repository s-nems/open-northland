import type { ScriptDocument } from '../script/document.js';
import type { LineField } from '../script/line-table.js';
import { type FieldHolder, GOAL_FIELDS, RESULT_FIELDS, storedIn } from '../script/lines.js';
import { NUMBER_SOURCE_FIELDS, numberSourceOf } from '../script/numbers.js';
import type { FindingPath } from './findings.js';

/** One line of a rule or one number source in a field of one, where it stands, and its stored fields. */
export interface RuleLine {
  /** The path to the line or the source in its script document. */
  readonly path: FindingPath;
  readonly line: FieldHolder;
  readonly fields: readonly LineField[];
  /** The seats the line's rule runs for; undefined in a rule that runs once. */
  readonly players: readonly number[] | undefined;
  /** Whether the line is a condition, or a source a condition holds. */
  readonly condition: boolean;
}

/** Every condition and action of every rule, in run order, each followed by the sources its fields hold. */
export function forEachRuleLine(script: ScriptDocument, visit: (line: RuleLine) => void): void {
  type Held = Pick<RuleLine, 'players' | 'condition'>;
  const holder = (path: FindingPath, line: FieldHolder, fields: readonly LineField[], held: Held): void => {
    visit({ path, line, fields, ...held });
    for (const field of fields) {
      const source = numberSourceOf(storedIn(line, field));
      if (source !== undefined)
        holder([...path, field.name], source, NUMBER_SOURCE_FIELDS[source.kind], held);
    }
  };
  for (const [folderAt, folder] of script.folders.entries()) {
    for (const [ruleAt, rule] of folder.rules.entries()) {
      const path = ['folders', folderAt, 'rules', ruleAt];
      const { seats: players } = rule;
      for (const [at, line] of rule.conditions.entries()) {
        holder([...path, 'conditions', at], line, GOAL_FIELDS[line.kind], { players, condition: true });
      }
      for (const [at, line] of rule.actions.entries()) {
        holder([...path, 'actions', at], line, RESULT_FIELDS[line.kind], { players, condition: false });
      }
    }
  }
}
