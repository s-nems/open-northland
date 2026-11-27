import { MAX_LONG_LIST_ENTRIES } from '@open-northland/data/map-format';
import {
  buildProblemReport,
  type Check,
  createProblemChecker,
  type IntendedMark,
  intendedMark,
  intendedMarksToSave,
  type ProblemRow,
} from '@open-northland/editor/check';
import { commitDocumentEdit, type History } from '@open-northland/editor/history';
import type { MapModel } from '@open-northland/editor/model';
import type { GameStageCheck } from './worker/link.js';

/** How long the map rests after an edit before the game's stages read it again: an editor design
 *  value. A stroke's changes come many a frame. */
const SETTLE_MS = 250;
/** How many times `settled` asks a failing worker before it answers with the rows it has. */
const SETTLE_TRIES = 2;

/** The open map's problems: the editor's checks over the map and the game's stages, folded with its
 *  intended marks. */
export interface MapProblems {
  /** The rows now, in the report's order: the editor's checks of the parts that changed run again
   *  here, the game's stages as of their last answer. */
  rows(): readonly ProblemRow[];
  /** The rows once the game's stages read the map as it stands. */
  settled(): Promise<readonly ProblemRow[]>;
  /** Mark every finding of a warning row intended, or take the marks back, as one step; false when
   *  the map holds as many marks as the format keeps. */
  setIntended(row: ProblemRow, intended: boolean): boolean;
  /** The marks of `intended` a save keeps: those whose warning still fires, each once. */
  keptMarks(intended: readonly IntendedMark[]): readonly IntendedMark[];
  /** `changed` hears each answer of the game's stages. */
  listen(changed: () => void): () => void;
  dispose(): void;
}

export interface MapProblemsDeps {
  readonly model: MapModel;
  readonly history: History;
  /** The editor's own checks, run on the page. */
  readonly checks: readonly Check<MapModel>[];
  readonly game: GameStageCheck;
}

const markKey = (mark: IntendedMark): string => `${mark.check}\n${mark.subject}`;

/**
 * The problems of `model`. A change marks the editor's checks that read its parts, and once the map
 * rests the game's stages read it in their worker; the rows are built again only when either has
 * something new.
 */
export function createMapProblems(deps: MapProblemsDeps): MapProblems {
  const { model, game } = deps;
  const checker = createProblemChecker(deps.checks);
  const listeners = new Set<() => void>();
  let due: ReturnType<typeof setTimeout> | undefined;
  let running: Promise<void> | null = null;
  let built: {
    readonly at: number;
    readonly checked: number | null;
    readonly rows: readonly ProblemRow[];
  } | null = null;

  const check = (): Promise<void> => {
    clearTimeout(due);
    due = undefined;
    const asked = game.check().then(() => {
      if (running === asked) running = null;
      for (const listener of listeners) listener();
    });
    running = asked;
    return asked;
  };
  const stopModel = model.listen((change) => {
    checker.markChanged(change.parts);
    clearTimeout(due);
    due = setTimeout(() => void check(), SETTLE_MS);
  });
  void check();

  const rows = (): readonly ProblemRow[] => {
    if (built !== null && built.at === model.generation && built.checked === game.checkedAt)
      return built.rows;
    const findings = [...game.findings, ...checker.refresh(model)];
    built = {
      at: model.generation,
      checked: game.checkedAt,
      rows: buildProblemReport(findings, model.meta.intended),
    };
    return built.rows;
  };

  return {
    rows,
    async settled() {
      for (let tries = 0; tries < SETTLE_TRIES && game.checkedAt !== model.generation; tries++) {
        await (running !== null && due === undefined ? running : check());
      }
      return rows();
    },
    setIntended(row, intended) {
      const { meta } = model;
      const marks = row.findings.map((finding) => intendedMark(finding.check, finding.subject));
      const own = new Set(marks.map(markKey));
      const held = new Set(meta.intended.map(markKey));
      const next = intended
        ? [...meta.intended, ...marks.filter((mark) => !held.has(markKey(mark)))]
        : meta.intended.filter((mark) => !own.has(markKey(mark)));
      if (next.length > MAX_LONG_LIST_ENTRIES) return false;
      commitDocumentEdit(model, deps.history, {
        stage: 'check',
        subMap: null,
        step: { key: intended ? 'check.steps.intended' : 'check.steps.unmarked', params: {} },
        swaps: [{ document: 'meta', base: meta, next: { ...meta, intended: next }, parts: [] }],
      });
      return true;
    },
    keptMarks: (intended) => intendedMarksToSave([...game.findings, ...checker.refresh(model)], intended),
    listen(changed) {
      listeners.add(changed);
      return () => listeners.delete(changed);
    },
    dispose() {
      clearTimeout(due);
      stopModel();
      listeners.clear();
      game.dispose();
    },
  };
}
