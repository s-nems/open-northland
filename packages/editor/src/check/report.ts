import type { ProblemFinding, ProblemMessage } from './checker.js';
import {
  CHECKS,
  type CheckDefinition,
  type CheckId,
  type StageId,
  stageOfCheck,
  type ValidationStage,
} from './ids.js';
import { type ProblemSubject, subjectKey } from './subject.js';

/** A warning the author marked „Tak ma być”, as `meta.intended` stores it. */
export interface IntendedMark {
  readonly check: string;
  readonly subject: string;
}

/** The list's sections in UI.md "Sprawdzenie" order. */
export type ProblemSection = 'blocks' | 'warning' | 'todo' | 'intended';
const SECTIONS: readonly ProblemSection[] = ['blocks', 'warning', 'todo', 'intended'];

/** Equal findings (same check, same message) fold into one row naming every subject. */
export interface ProblemRow {
  readonly section: ProblemSection;
  readonly check: CheckId;
  readonly stage: StageId;
  readonly message: ProblemMessage;
  readonly subjects: readonly ProblemSubject[];
  /** A refusal, or a step standing in for one: it stops „Zagraj”. */
  readonly blocksPlay: boolean;
}

export interface ProblemCounts {
  readonly blocks: number;
  readonly warnings: number;
  readonly todo: number;
}

/**
 * The rows of the check list from fresh findings. A firing step that stands in for a validation stage
 * hides that stage's refusals; a warning with a matching mark moves to `intended`.
 */
export function buildProblemReport(
  findings: readonly ProblemFinding[],
  intended: readonly IntendedMark[],
): readonly ProblemRow[] {
  const marks = new Set(intended.map(markKey));
  const replaced = new Set<ValidationStage>();
  for (const { check } of findings) {
    const definition: CheckDefinition = CHECKS[check];
    if (definition.severity === 'todo' && definition.standsInFor !== undefined) {
      replaced.add(definition.standsInFor);
    }
  }

  type FoldedRow = ProblemRow & { subjects: ProblemSubject[] };
  const sections: Record<ProblemSection, Map<string, FoldedRow>> = {
    blocks: new Map(),
    warning: new Map(),
    todo: new Map(),
    intended: new Map(),
  };
  for (const finding of findings) {
    const definition: CheckDefinition = CHECKS[finding.check];
    if (definition.severity === 'blocks' && replaced.has(definition.refusal)) continue;
    const section = sectionOf(definition, marks.has(markKey(markOf(finding))));
    const rows = sections[section];
    const fold = `${finding.check}\n${finding.message.key}\n${paramsKey(finding.message)}`;
    const row = rows.get(fold);
    if (row !== undefined) {
      row.subjects.push(finding.subject);
      continue;
    }
    rows.set(fold, {
      section,
      check: finding.check,
      stage: stageOfCheck(finding.check),
      message: finding.message,
      subjects: [finding.subject],
      blocksPlay:
        definition.severity === 'blocks' ||
        (definition.severity === 'todo' && definition.standsInFor !== undefined),
    });
  }
  return SECTIONS.flatMap((section) => [...sections[section].values()]);
}

/** Rows counted on the tabs and the status bar, of one stage or all; intended rows leave the count. */
export function countProblems(rows: readonly ProblemRow[], stage?: StageId): ProblemCounts {
  let blocks = 0;
  let warnings = 0;
  let todo = 0;
  for (const row of rows) {
    if (stage !== undefined && row.stage !== stage) continue;
    if (row.section === 'blocks') blocks++;
    else if (row.section === 'warning') warnings++;
    else if (row.section === 'todo') todo++;
  }
  return { blocks, warnings, todo };
}

/** The marks a save keeps: those whose warning still fires, each once. */
export function intendedMarksToSave(
  findings: readonly ProblemFinding[],
  intended: readonly IntendedMark[],
): readonly IntendedMark[] {
  const firing = new Set(
    findings.filter((finding) => CHECKS[finding.check].severity === 'warning').map((f) => markKey(markOf(f))),
  );
  const kept = new Map<string, IntendedMark>();
  for (const mark of intended) {
    const key = markKey(mark);
    if (firing.has(key) && !kept.has(key)) kept.set(key, mark);
  }
  return [...kept.values()];
}

function sectionOf(definition: CheckDefinition, marked: boolean): ProblemSection {
  if (definition.severity === 'warning') return marked ? 'intended' : 'warning';
  return definition.severity;
}

function markOf(finding: ProblemFinding): IntendedMark {
  return { check: finding.check, subject: subjectKey(finding.subject) };
}

function markKey(mark: IntendedMark): string {
  return `${mark.check}\n${mark.subject}`;
}

function paramsKey(message: ProblemMessage): string {
  return JSON.stringify(Object.entries(message.params).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
}
