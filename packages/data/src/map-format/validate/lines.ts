import { GOAL_FIELDS, type GoalLine, type LineField, RESULT_FIELDS, type ResultLine } from '../lines.js';
import type { Rule, ScriptDocument } from '../script.js';
import type { FindingPath } from './findings.js';

/** One line of a rule, where it stands, and its stored fields; a raw line has none. */
export interface RuleLine {
  readonly rule: Rule;
  /** The path to the line in its script document. */
  readonly path: FindingPath;
  readonly line: GoalLine | ResultLine;
  readonly fields: readonly LineField[];
}

/** Every condition and action of every rule, in run order. */
export function forEachRuleLine(script: ScriptDocument, visit: (line: RuleLine) => void): void {
  for (const [folderAt, folder] of script.folders.entries()) {
    for (const [ruleAt, rule] of folder.rules.entries()) {
      const path = ['folders', folderAt, 'rules', ruleAt];
      for (const [at, line] of rule.conditions.entries()) {
        const fields = line.op === 'raw' ? [] : GOAL_FIELDS[line.op];
        visit({ rule, path: [...path, 'conditions', at], line, fields });
      }
      for (const [at, line] of rule.actions.entries()) {
        const fields = line.op === 'raw' ? [] : RESULT_FIELDS[line.op];
        visit({ rule, path: [...path, 'actions', at], line, fields });
      }
    }
  }
}

/** What a typed line holds in the field named `name`: its value, or null while unfilled. */
export function storedIn(line: GoalLine | ResultLine, name: string): unknown {
  const stored: Readonly<Record<string, unknown>> = line;
  return stored[name];
}
