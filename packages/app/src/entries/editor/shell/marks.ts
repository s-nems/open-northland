import { countProblems, type ProblemRow } from '@open-northland/editor/check';
import type { StageId } from '@open-northland/editor/model';
import { GLYPH } from '../../../hud/dom/icons.js';
import type { EditorMessages } from '../../../i18n/editor/index.js';
import { formatMessage, type PluralForms, pluralForm } from '../../../i18n/index.js';

/**
 * The state of a stage or of the whole map, never told by colour alone (UI.md "Focus, contrast and
 * size"): an empty ring, a tick, a count in a square (warnings) or a count in a round seal (blocks play).
 * `notBuilt` is the empty ring of what has no check behind it yet.
 */
export type MarkState = 'empty' | 'started' | 'warnings' | 'blocking' | 'notBuilt';

/** What a round seal shows when it stands for what blocks play rather than counts it. */
export const BLOCKING_SIGN = '!';

/** The map's problem rows, or null while no check runs on it. */
export type Problems = readonly ProblemRow[] | null;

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
 * A stage tab's mark: its own rows that block play, else its warnings, else whether the author began
 * the stage. The Check stage speaks for the whole map, and its tick means nothing is left to do; with
 * no check running it promises nothing, and a stage holding `refused` reasons the game's start gives
 * shows them as rows that block play.
 */
export function stageMark(stage: StageId, problems: Problems, started: boolean, refused = 0): StageMark {
  if (problems === null) {
    if (refused > 0) return { state: 'blocking', count: refused };
    return { state: stage === 'check' ? 'notBuilt' : started ? 'started' : 'empty', count: 0 };
  }
  const counts = countProblems(problems, stage === 'check' ? undefined : stage);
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
 * checking; with neither, the steps a map in progress has left, or that it is ready to play. With no
 * check running it says so instead.
 */
export function problemSummary(
  problems: Problems,
  words: EditorMessages['shell']['problems'],
  localeTag: string,
): ProblemSummary {
  if (problems === null) return { state: 'notBuilt', text: words.notBuilt };
  const counts = countProblems(problems);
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
