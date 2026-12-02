import { MAX_LIST_ENTRIES } from '@open-northland/map-format';
import { commitDocumentEdit, type History } from '../history/index.js';
import type { IntendedMark, MapModel } from '../model/index.js';
import type { Finding } from './checker.js';
import { intendedMark, intendedMarksToSave, markKey, type ProblemRow } from './report.js';

/** Marks every finding of warning `row` intended, or takes the marks back, as one step; false when the
 *  map would hold more marks than the format keeps. */
export function setIntendedMarks(
  model: MapModel,
  history: History,
  row: ProblemRow,
  intended: boolean,
): boolean {
  const { editor } = model;
  const marks = row.findings.map((finding) => intendedMark(finding.check, finding.subject));
  const own = new Set(marks.map(markKey));
  const held = new Set(editor.intended.map(markKey));
  const next = intended
    ? [...editor.intended, ...marks.filter((mark) => !held.has(markKey(mark)))]
    : editor.intended.filter((mark) => !own.has(markKey(mark)));
  if (next.length > MAX_LIST_ENTRIES) return false;
  commitDocumentEdit(model, history, {
    stage: 'check',
    subMap: null,
    step: { key: intended ? 'check.steps.intended' : 'check.steps.unmarked', params: {} },
    swaps: [{ document: 'editor', base: editor, next: { ...editor, intended: next }, parts: [] }],
  });
  return true;
}

/** The findings of the checks run on the page, and of their ids. */
export interface PageFindings {
  readonly ids: ReadonlySet<string>;
  readonly findings: readonly Finding[];
}

/** The game's stages' last findings, and whether they read the map as it stands, ran and listed all. */
export interface GameFindings {
  readonly findings: readonly Finding[];
  readonly current: boolean;
}

/** The marks of `intended` a save keeps: those whose warning still fires, each once. While the game's
 *  findings are not current, a mark of a check the page does not run stays. */
export function keptIntendedMarks(
  intended: readonly IntendedMark[],
  page: PageFindings,
  game: GameFindings,
): readonly IntendedMark[] {
  if (game.current) return intendedMarksToSave([...game.findings, ...page.findings], intended);
  const kept = new Set(intendedMarksToSave(page.findings, intended).map(markKey));
  const unique = new Map(intended.map((mark) => [markKey(mark), mark]));
  return [...unique.values()].filter((mark) => !page.ids.has(mark.check) || kept.has(markKey(mark)));
}
