import type { History } from '@open-northland/editor/history';

/** The history states on either side of a step the agent recorded. */
export interface AgentStepStates {
  readonly before: object;
  readonly after: object;
}

/** The steps between the anchor and the state the history stands at, the agent's and the player's. */
export interface AnchorSteps {
  readonly agent: number;
  readonly player: number;
}

/** A rollback that ran: what it undid, and the way to redo it all while the history still can. */
export interface RolledBack {
  readonly steps: AnchorSteps;
  /** Redoes every step the rollback undid and holds its anchor again; false when a later step dropped
   *  those redos, and nothing changes then. */
  restore(): boolean;
}

/**
 * The point an AI agent's work on one map can be rolled back to: the history state just before the
 * agent's first step while none is held. A chat is everything the agent changed since then, whatever
 * the player did in between. The anchor is let go by `clear` (the switch went off, the map closed, a
 * rollback ran); one the history can no longer undo to (the step limit, a dropped redo) offers no
 * rollback, and the agent's next step takes its place, as it does when none of the agent's steps since
 * the anchor stands.
 */
export interface AgentAnchor {
  /** Whether an anchor is held, reachable or not. */
  readonly held: boolean;
  wrote(states: AgentStepStates): void;
  /** Null while no anchor is held, the history cannot undo to it, or no step of the agent's stands
   *  since it. */
  steps(): AnchorSteps | null;
  /** Undoes every step since the anchor, as one gesture, and lets the anchor go; null when `steps` is. */
  rollBack(): RolledBack | null;
  clear(): void;
}

export function createAgentAnchor(history: History): AgentAnchor {
  let anchor: object | null = null;
  /** The states after the agent's steps, which tell its steps from the player's. */
  let agentStates = new Set<object>();

  const steps = (): AnchorSteps | null => {
    if (anchor === null) return null;
    const total = history.undosTo(anchor);
    if (total === null || total === 0) return null;
    let agent = 0;
    for (const state of agentStates) {
      const undos = history.undosTo(state);
      if (undos !== null && undos < total) agent += 1;
    }
    // Steps of the player's alone are no chat to roll back.
    return agent === 0 ? null : { agent, player: total - agent };
  };

  return {
    get held() {
      return anchor !== null;
    },
    wrote({ before, after }) {
      for (const state of agentStates) if (history.stepsTo(state) === null) agentStates.delete(state);
      // No step of the agent's before this one stands since the anchor: the player's steps since it are
      // no part of a chat, and this step starts one.
      if (steps() === null) {
        anchor = before;
        agentStates = new Set();
      }
      agentStates.add(after);
    },
    steps,
    rollBack() {
      const undone = steps();
      if (anchor === null || undone === null) return null;
      const target = history.state;
      const held = { anchor, agentStates };
      anchor = null;
      agentStates = new Set();
      for (let left = undone.agent + undone.player; left > 0; left -= 1) history.undo();
      return {
        steps: undone,
        restore() {
          const redos = history.stepsTo(target);
          if (redos === null || history.undosTo(target) !== null) return false;
          for (let left = redos; left > 0; left -= 1) history.redo();
          anchor = held.anchor;
          agentStates = held.agentStates;
          return true;
        },
      };
    },
    clear() {
      anchor = null;
      agentStates = new Set();
    },
  };
}
