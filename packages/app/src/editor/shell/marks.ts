import { countProblems, type ProblemRow } from '@open-northland/editor/check';
import type { StageId } from '@open-northland/editor/model';
import { countText } from '@open-northland/i18n';
import { GLYPH } from '@open-northland/ui/icons';
import type { EditorMessages } from '../../i18n/editor/index.js';

/**
 * The state of a stage or of the whole map, never told by colour alone: an empty ring, a tick, a count in a
 * square (warnings) or a count in a round seal (blocks play).
 */
export type MarkState = 'empty' | 'started' | 'warnings' | 'blocking';

/** What a round seal shows when it stands for what blocks play rather than counts it. */
export const BLOCKING_SIGN = '!';

/** Show a state on a mark: a ring, a tick, or the count in a square or a seal. */
export function paintMark(mark: HTMLElement, state: MarkState, count: string): void {
  if (mark.dataset.state === state && mark.textContent === count) return;
  mark.dataset.state = state;
  // Replaces a tick's glyph too, which a text write that finds no text to change would keep.
  if (state === 'started') mark.innerHTML = GLYPH.check;
  else mark.textContent = count;
}

export interface StageMark {
  readonly state: MarkState;
  /** The rows behind a square or a seal; 0 for a ring or a tick. */
  readonly count: number;
}

/**
 * A stage tab's mark: its own rows that block play, else its warnings, else a ring while it has steps
 * left before the first game, else a tick. The Check stage speaks for the whole map.
 */
export function stageMark(stage: StageId, problems: readonly ProblemRow[]): StageMark {
  const counts = countProblems(problems, stage === 'check' ? undefined : stage);
  if (counts.blocks > 0) return { state: 'blocking', count: counts.blocks };
  if (counts.warnings > 0) return { state: 'warnings', count: counts.warnings };
  return { state: counts.todo > 0 ? 'empty' : 'started', count: 0 };
}

export interface ProblemSummary {
  readonly state: MarkState;
  readonly text: string;
}

/**
 * The status bar's line about the whole map: what blocks play and what is worth
 * checking; with neither, the steps a map in progress has left, or that it is ready to play.
 */
export function problemSummary(
  problems: readonly ProblemRow[],
  words: EditorMessages['shell']['problems'],
  localeTag: string,
): ProblemSummary {
  const counts = countProblems(problems);
  const parts: string[] = [];
  if (counts.blocks > 0) parts.push(countText(words.blocks, counts.blocks, localeTag));
  if (counts.warnings > 0) parts.push(countText(words.warnings, counts.warnings, localeTag));
  if (parts.length > 0) {
    return { state: counts.blocks > 0 ? 'blocking' : 'warnings', text: parts.join(words.separator) };
  }
  if (counts.todo > 0) return { state: 'empty', text: countText(words.todo, counts.todo, localeTag) };
  return { state: 'started', text: words.ready };
}
