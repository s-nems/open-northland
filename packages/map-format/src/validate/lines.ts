import type { ScriptDocument } from '../script/document.js';
import { type FieldHolder, GOAL_FIELDS, type LineField, RESULT_FIELDS, storedIn } from '../script/lines.js';
import { NUMBER_SOURCE_FIELDS, numberSourceOf } from '../script/numbers.js';
import type { FindingPath } from './findings.js';

/** One line of a rule or one number source in a field of one, where it stands, and its stored fields. */
export interface RuleLine {
  /** The path to the line or the source in its script document. */
  readonly path: FindingPath;
  readonly line: FieldHolder;
  readonly fields: readonly LineField[];
}

/** Every condition and action of every rule, in run order, each followed by the sources its fields hold. */
export function forEachRuleLine(script: ScriptDocument, visit: (line: RuleLine) => void): void {
  const holder = (path: FindingPath, line: FieldHolder, fields: readonly LineField[]): void => {
    visit({ path, line, fields });
    for (const field of fields) {
      const source = numberSourceOf(storedIn(line, field));
      if (source !== undefined) holder([...path, field.name], source, NUMBER_SOURCE_FIELDS[source.kind]);
    }
  };
  for (const [folderAt, folder] of script.folders.entries()) {
    for (const [ruleAt, rule] of folder.rules.entries()) {
      const path = ['folders', folderAt, 'rules', ruleAt];
      for (const [at, line] of rule.conditions.entries()) {
        holder([...path, 'conditions', at], line, GOAL_FIELDS[line.kind]);
      }
      for (const [at, line] of rule.actions.entries()) {
        holder([...path, 'actions', at], line, RESULT_FIELDS[line.kind]);
      }
    }
  }
}
