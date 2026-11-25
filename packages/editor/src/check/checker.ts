import { CHECKS, type CheckId, type ModelPart } from './ids.js';
import type { ProblemSubject } from './subject.js';

/** A key of the app's editor catalogue with its parameters; the package holds no text. */
export interface ProblemMessage {
  readonly key: string;
  readonly params: Readonly<Record<string, string | number>>;
}

export interface Finding {
  readonly subject: ProblemSubject;
  readonly message: ProblemMessage;
}

export interface ProblemFinding extends Finding {
  readonly check: CheckId;
}

/** One check over a model; what it reads is declared by its row in `CHECKS`. */
export interface Check<Model> {
  readonly id: CheckId;
  run(model: Model): readonly Finding[];
}

export interface ProblemChecker<Model> {
  /** Marks the checks reading any of `parts` for the next refresh. */
  markChanged(parts: Iterable<ModelPart>): void;
  /** Reruns the marked checks (every check on the first call); findings in `CHECKS` order. */
  refresh(model: Model): readonly ProblemFinding[];
}

interface CheckState<Model> {
  readonly check: Check<Model>;
  readonly reads: ReadonlySet<ModelPart>;
  stale: boolean;
  findings: readonly ProblemFinding[];
}

export function createProblemChecker<Model>(checks: readonly Check<Model>[]): ProblemChecker<Model> {
  const tableOrder = Object.keys(CHECKS);
  const states: CheckState<Model>[] = checks
    .map((check) => ({ check, reads: new Set(CHECKS[check.id].reads), stale: true, findings: [] }))
    .sort((a, b) => tableOrder.indexOf(a.check.id) - tableOrder.indexOf(b.check.id));
  for (let index = 1; index < states.length; index++) {
    const id = states[index]?.check.id;
    if (id === states[index - 1]?.check.id) throw new Error(`check ${id} is given twice`);
  }

  return {
    markChanged(parts) {
      for (const part of parts) {
        for (const state of states) if (state.reads.has(part)) state.stale = true;
      }
    },
    refresh(model) {
      for (const state of states) {
        if (!state.stale) continue;
        const check = state.check.id;
        state.findings = state.check.run(model).map((finding) => ({ ...finding, check }));
        state.stale = false;
      }
      return states.flatMap((state) => state.findings);
    },
  };
}
