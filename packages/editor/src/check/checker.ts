import type { CatalogueText, ModelPart } from '../model/index.js';
import { CHECKS, type CheckId } from './ids.js';
import type { ProblemSubject } from './subject.js';

export interface Finding {
  readonly check: CheckId;
  readonly subject: ProblemSubject;
  /**
   * The row's sentence. A row folds equal findings, so a message whose findings may fold is written in
   * plural forms chosen by `count`, the number of findings its row holds.
   */
  readonly message: CatalogueText;
  /**
   * The label of the control that leads to the fix, named after it („Postaw start gracza 3”); a folded
   * row shows it as the link to this finding, so it names its subject where the message does not. Null
   * when the finding leads nowhere.
   */
  readonly fix: CatalogueText | null;
}

/** One pass over a model that may report several check ids; it reruns when a part they read changes. */
export interface Check<Model> {
  readonly ids: readonly CheckId[];
  run(model: Model): readonly Finding[];
}

export interface ProblemChecker<Model> {
  /** Marks the checks reading any of `parts` for the next refresh. */
  markChanged(parts: Iterable<ModelPart>): void;
  /** Reruns the marked checks (every check on the first call) and returns all current findings. */
  refresh(model: Model): readonly Finding[];
}

interface CheckState<Model> {
  readonly check: Check<Model>;
  readonly reads: ReadonlySet<ModelPart>;
  stale: boolean;
  findings: readonly Finding[];
}

export function createProblemChecker<Model>(checks: readonly Check<Model>[]): ProblemChecker<Model> {
  const claimed = new Set<CheckId>();
  for (const { ids } of checks) {
    for (const id of ids) {
      if (claimed.has(id)) throw new Error(`check id ${id} is claimed by two checks`);
      claimed.add(id);
    }
  }
  const states: CheckState<Model>[] = checks.map((check) => ({
    check,
    reads: new Set(check.ids.flatMap((id) => CHECKS[id].reads)),
    stale: true,
    findings: [],
  }));

  return {
    markChanged(parts) {
      for (const part of parts) {
        for (const state of states) if (state.reads.has(part)) state.stale = true;
      }
    },
    refresh(model) {
      for (const state of states) {
        if (!state.stale) continue;
        state.findings = state.check.run(model);
        for (const { check } of state.findings) {
          if (!state.check.ids.includes(check))
            throw new Error(`a check reported ${check} it does not declare`);
        }
        state.stale = false;
      }
      return states.flatMap((state) => state.findings);
    },
  };
}
