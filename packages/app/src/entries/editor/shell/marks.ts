import type { ProblemCounts, ProblemRow } from '@open-northland/editor/check';
import { countProblems } from '@open-northland/editor/check';
import type { StageId } from '@open-northland/editor/model';
import type { EditorMessages } from '../../../i18n/editor/index.js';
import { formatMessage, type PluralForms, pluralForm } from '../../../i18n/index.js';

/**
 * The state of a stage or of the whole map, never told by colour alone (UI.md "Focus, contrast and
 * size"): an empty ring, a tick, a count in a square (warnings) or a count in a round seal (blocks play).
 */
export type MarkState = 'empty' | 'started' | 'warnings' | 'blocking';

export interface StageMark {
  readonly state: MarkState;
  /** The rows behind a square or a seal; 0 for a ring or a tick. */
  readonly count: number;
}

/**
 * A stage tab's mark: its own rows that block play, else its warnings, else whether the author began
 * the stage. The Check stage speaks for the whole map, and its tick means nothing is left to do.
 */
export function stageMark(stage: StageId, rows: readonly ProblemRow[], started: boolean): StageMark {
  const counts = countProblems(rows, stage === 'check' ? undefined : stage);
  if (counts.blocks > 0) return { state: 'blocking', count: counts.blocks };
  if (counts.warnings > 0) return { state: 'warnings', count: counts.warnings };
  if (stage === 'check') return { state: counts.todo > 0 ? 'empty' : 'started', count: 0 };
  return { state: started ? 'started' : 'empty', count: 0 };
}

export interface ProblemSummary {
  readonly state: MarkState;
  readonly text: string;
}

/**
 * The status bar's line about the whole map (UI.md "Status bar"): what blocks play and what is worth
 * checking; with neither, the steps a map in progress has left, or that it is ready to play.
 */
export function problemSummary(
  counts: ProblemCounts,
  words: EditorMessages['shell']['problems'],
  localeTag: string,
): ProblemSummary {
  const counted = (forms: PluralForms, count: number): string =>
    formatMessage(pluralForm(count, forms, localeTag), { count });
  const parts: string[] = [];
  if (counts.blocks > 0) parts.push(counted(words.blocks, counts.blocks));
  if (counts.warnings > 0) parts.push(counted(words.warnings, counts.warnings));
  if (parts.length > 0) {
    return { state: counts.blocks > 0 ? 'blocking' : 'warnings', text: parts.join(words.separator) };
  }
  if (counts.todo > 0) return { state: 'empty', text: counted(words.todo, counts.todo) };
  return { state: 'started', text: words.ready };
}
