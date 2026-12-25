import type { MapNode } from '@open-northland/data';
import type { CatalogueText, ModelPart } from '../model/index.js';
import type { Fix } from './fix.js';
import { CHECKS, type CheckId, type EditorCheckId, type ProblemStage } from './ids.js';
import type { ProblemSubject } from './subject.js';

export interface Finding {
  readonly check: CheckId;
  readonly subject: ProblemSubject;
  /**
   * The row's sentence. A row folds equal findings, so a message whose findings may fold is written in
   * plural forms chosen by `count`, the number of findings its row holds. A refusal's message is its
   * reason and parameters, which the game's own words tell.
   */
  readonly message: CatalogueText;
  /**
   * The control that leads to the fix; a folded row shows its label as the link to this finding, so
   * the label names its subject where the message does not. Null when the finding leads nowhere.
   */
  readonly fix: Fix | null;
  /** The stage that holds what a refusal is about, which its reason does not name; an editor check's
   *  id names its stage. */
  readonly stage?: ProblemStage;
  /** The node of its scope the view moves to for it, where its subject is no cell. */
  readonly node?: MapNode;
}

/** One pass over a model that may report several check ids; it reruns when a part they read changes. */
export interface Check<Model> {
  readonly ids: readonly EditorCheckId[];
  run(model: Model): readonly Finding[];
  /** False while the check cannot tell, as before a measure it reads ended: a save then keeps the
   *  marks of its ids. */
  known?(model: Model): boolean;
}

interface ProblemChecker<Model> {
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
  const claimed = new Set<EditorCheckId>();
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
          if (!state.check.ids.some((id) => id === check))
            throw new Error(`a check reported ${check} it does not declare`);
        }
        state.stale = false;
      }
      return states.flatMap((state) => state.findings);
    },
  };
}
