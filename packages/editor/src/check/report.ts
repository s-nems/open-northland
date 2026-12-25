import type { SubMapId } from '@open-northland/data';
import { isRefusalReason, VALIDATION_STAGES } from '@open-northland/map-format';
import type { CatalogueText, IntendedMark } from '../model/index.js';
import type { Finding } from './checker.js';
import {
  CHECKS,
  type CheckDefinition,
  type CheckId,
  definitionOf,
  type ProblemStage,
  type RefusalDefinition,
  stageOfCheck,
} from './ids.js';
import type { ProblemSubject } from './subject.js';

/** The list's sections, top to bottom. */
export type ProblemSection = 'blocks' | 'warning' | 'todo' | 'intended';
const SECTIONS: readonly ProblemSection[] = ['blocks', 'warning', 'todo', 'intended'];

/** Equal findings (same check, same message) fold into one row that keeps each of them. */
export interface ProblemRow {
  readonly section: ProblemSection;
  readonly check: CheckId;
  readonly stage: ProblemStage;
  readonly message: CatalogueText;
  /** In the order the checks reported them: each one's subject and fix. */
  readonly findings: readonly Finding[];
  /** A refusal, or a step standing in for one: it stops „Zagraj”. */
  readonly blocksPlay: boolean;
}

interface ProblemCounts {
  readonly blocks: number;
  readonly warnings: number;
  readonly todo: number;
}

/** Refusals in the order of the game's stages, then the editor's checks in `CHECKS` order. */
const TABLE_ORDER: ReadonlyMap<string, number> = new Map(
  [...VALIDATION_STAGES, ...Object.keys(CHECKS)].map((id, index) => [id, index]),
);

type Definition = CheckDefinition | RefusalDefinition;

/**
 * The rows of the check list from fresh findings, in section order and then table order, refusals in
 * the order of the game's stages. A firing step that replaces Playable hides the Playable refusals; a
 * warning with a matching mark moves to `intended`. Equal findings of another stage stay apart.
 */
export function buildProblemReport(
  findings: readonly Finding[],
  intended: readonly IntendedMark[],
): readonly ProblemRow[] {
  const marks = new Set(intended.map(markKey));
  const replacing = findings.some(({ check }) => replacesPlayable(definitionOf(check)));
  const hidesRefusal = replacing && findings.some(({ check }) => isPlayableRefusal(definitionOf(check)));

  type FoldedRow = ProblemRow & { findings: Finding[] };
  const sections: Record<ProblemSection, Map<string, FoldedRow>> = {
    blocks: new Map(),
    warning: new Map(),
    todo: new Map(),
    intended: new Map(),
  };
  for (const finding of [...findings].sort((a, b) => tableIndex(a.check) - tableIndex(b.check))) {
    const definition = definitionOf(finding.check);
    if (replacing && isPlayableRefusal(definition)) continue;
    const section = sectionOf(definition, marks.has(markKey(intendedMark(finding.check, finding.subject))));
    const rows = sections[section];
    const stage = stageOfFinding(finding);
    const fold = foldKey(finding.check, stage, finding.message, finding.subject.subMap);
    const row = rows.get(fold);
    if (row !== undefined) {
      row.findings.push(finding);
      continue;
    }
    rows.set(fold, {
      section,
      check: finding.check,
      stage,
      message: finding.message,
      findings: [finding],
      blocksPlay: definition.severity === 'blocks' || (replacesPlayable(definition) && hidesRefusal),
    });
  }
  return SECTIONS.flatMap((section) => [...sections[section].values()]);
}

/** A row's identity across rebuilds of the list: its section and what it folds. */
export function problemRowKey(row: ProblemRow): string {
  return `${row.section}\n${foldKey(row.check, row.stage, row.message, row.findings[0]?.subject.subMap ?? null)}`;
}

/** Rows counted on the tabs and the status bar, of one stage or all; intended rows leave the count. */
export function countProblems(rows: readonly ProblemRow[], stage?: ProblemStage): ProblemCounts {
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

/** The mark of the warning `check` raises about `subject`, as the editor's document keeps it; an
 *  asset is map-wide, so its mark names no sub-map. */
export function intendedMark(check: CheckId, { subMap, thing }: ProblemSubject): IntendedMark {
  return { check, ...(subMap === null || thing.kind === 'asset' ? {} : { subMap }), target: thing };
}

/** The marks a save keeps: those whose warning still fires, each once. */
export function intendedMarksToSave(
  findings: readonly Finding[],
  intended: readonly IntendedMark[],
): readonly IntendedMark[] {
  const firing = new Set(
    findings
      .filter((finding) => definitionOf(finding.check).severity === 'warning')
      .map((finding) => markKey(intendedMark(finding.check, finding.subject))),
  );
  const kept = new Map<string, IntendedMark>();
  for (const mark of intended) {
    const key = markKey(mark);
    if (firing.has(key) && !kept.has(key)) kept.set(key, mark);
  }
  return [...kept.values()];
}

/** The stage a finding's row stands under: the one its check's id names, a refusal's own. */
function stageOfFinding(finding: Finding): ProblemStage {
  return isRefusalReason(finding.check) ? (finding.stage ?? 'check') : stageOfCheck(finding.check);
}

function replacesPlayable(definition: Definition): boolean {
  return definition.severity === 'todo' && definition.replacesPlayable === true;
}

function isPlayableRefusal(definition: Definition): boolean {
  return definition.severity === 'blocks' && definition.refusal === 'playable';
}

function sectionOf(definition: Definition, marked: boolean): ProblemSection {
  if (definition.severity === 'warning') return marked ? 'intended' : 'warning';
  return definition.severity;
}

function tableIndex(check: CheckId): number {
  const definition = definitionOf(check);
  const index = TABLE_ORDER.get(definition.severity === 'blocks' ? definition.refusal : check);
  if (index === undefined) throw new Error(`check id ${check} is not in the table`);
  return index;
}

/** What tells two marks apart: their check and their subject. */
export function markKey({ check, subMap, target }: IntendedMark): string {
  return `${check}\n${subMap ?? ''}\n${JSON.stringify(target)}`;
}

/** A message that names a seat names one of its scope's, so its findings of two scopes stay apart. */
function foldKey(
  check: CheckId,
  stage: ProblemStage,
  message: CatalogueText,
  subMap: SubMapId | null,
): string {
  const scope = typeof message.params.seat === 'number' ? (subMap ?? '') : '';
  return `${check}\n${stage}\n${message.key}\n${paramsKey(message)}\n${scope}`;
}

function paramsKey(message: CatalogueText): string {
  return JSON.stringify(Object.entries(message.params).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
}
