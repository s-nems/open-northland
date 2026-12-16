import {
  buildProblemReport,
  type Check,
  createProblemChecker,
  keptIntendedMarks,
  type ProblemRow,
  setIntendedMarks,
} from '@open-northland/editor/check';
import type { History } from '@open-northland/editor/history';
import type { IntendedMark, MapModel } from '@open-northland/editor/model';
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
  /** The settled rows that block play: the game's refusals and the first steps that stand in for
   *  them, which „Zagraj”, the file's draft mark and the stage's foot all read. */
  blocking(): Promise<readonly ProblemRow[]>;
  /** Mark every finding of a warning row intended, or take the marks back, as one step; false when
   *  the map holds as many marks as the format keeps. */
  setIntended(row: ProblemRow, intended: boolean): boolean;
  /** The marks of `intended` a save keeps: those whose warning still fires, each once. A mark of the
   *  game's stages or the ground stays while their last answer read an older map, failed or listed
   *  fewer findings than it found. */
  keptMarks(intended: readonly IntendedMark[]): readonly IntendedMark[];
  /** What the list says beside its rows: how many findings the game's stages found past those they
   *  list, and whether their last check did not run. */
  health(): { readonly omitted: number; readonly failed: boolean };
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
  /** Measures an editor check reads beside the map, such as what a room sends: each new one runs the
   *  checks of the map's files again. */
  readonly measures?: { listen(measured: () => void): () => void };
}

/**
 * The problems of `model`. A change marks the editor's checks that read its parts, and once the map
 * rests the game's stages read it in their worker; the rows are built again only when either has
 * something new.
 */
export function createMapProblems(deps: MapProblemsDeps): MapProblems {
  const { model, game } = deps;
  const checker = createProblemChecker(deps.checks);
  /** The checks run on the page, whose marks a save may judge whatever the worker answered. */
  const pageIds: ReadonlySet<string> = new Set(deps.checks.flatMap((check) => check.ids));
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
  const stopMeasures = deps.measures?.listen(() => {
    checker.markChanged(['assets']);
    built = null;
    for (const listener of listeners) listener();
  });
  void check();

  const rows = (): readonly ProblemRow[] => {
    if (built !== null && built.at === model.generation && built.checked === game.checkedAt)
      return built.rows;
    const findings = [...game.findings, ...checker.refresh(model)];
    built = {
      at: model.generation,
      checked: game.checkedAt,
      rows: buildProblemReport(findings, model.editor.intended),
    };
    return built.rows;
  };

  const settled = async (): Promise<readonly ProblemRow[]> => {
    for (let tries = 0; tries < SETTLE_TRIES && game.checkedAt !== model.generation; tries++) {
      await (running !== null && due === undefined ? running : check());
    }
    return rows();
  };
  return {
    rows,
    settled,
    blocking: async () => (await settled()).filter((row) => row.blocksPlay),
    setIntended: (row, intended) => setIntendedMarks(model, deps.history, row, intended),
    keptMarks: (intended) =>
      keptIntendedMarks(
        intended,
        {
          ids: pageIds,
          findings: checker.refresh(model),
          unknown: new Set(
            deps.checks.filter((check) => check.known?.(model) === false).flatMap((check) => check.ids),
          ),
        },
        {
          findings: game.findings,
          current: game.checkedAt === model.generation && !game.failed && game.omitted === 0,
        },
      ),
    health: () => ({ omitted: game.omitted, failed: game.failed }),
    listen(changed) {
      listeners.add(changed);
      return () => listeners.delete(changed);
    },
    dispose() {
      clearTimeout(due);
      stopModel();
      stopMeasures?.();
      listeners.clear();
      game.dispose();
    },
  };
}
