import type { History } from '@open-northland/editor/history';
import {
  type AgentAnchor,
  type AgentStepStates,
  type AnchorSteps,
  createAgentAnchor,
  type RolledBack,
} from './anchor.js';

/** How a write ended: it recorded a step, was a dry run that checked a batch, changed nothing (a write
 *  of what stood), was refused, or the editor failed while answering. */
export type AgentCallOutcome = 'applied' | 'checked' | 'unchanged' | 'refused' | 'failed';

/** One row of the call log. It never holds a call's arguments or its answer. */
export interface AgentCallRow {
  /** When the call came, in ms of the page's clock. */
  readonly at: number;
  readonly tool: string;
  /** A write's note, which names its undo step, and how it ended; null for a read. */
  readonly write: { readonly note: string; readonly outcome: AgentCallOutcome } | null;
}

/** How a call's answer came: a reply with its text, a refusal among them, or a failure of the host. */
export type AgentCallEnd = { readonly isError: boolean; readonly text?: string } | 'threw';

/** The open map as the activity follows it. */
export interface AgentActivityMap {
  readonly history: History;
  /** Calls `listener` on each change of the map; the answer stops it. */
  listen(listener: () => void): () => void;
}

/**
 * What an AI agent did on this page, for the AI popover: the newest calls, whether one is being
 * answered, and the anchor of the open map with its rollback. Page memory only: switching the server
 * off forgets it all, another map or a closed one lets the anchor go.
 */
export interface AgentActivity {
  /** Oldest first, at most {@link MAX_LOGGED_CALLS}. */
  readonly calls: readonly AgentCallRow[];
  readonly working: boolean;
  steps(): AnchorSteps | null;
  rollBack(): RolledBack | null;
  /** Calls `listener` after the log, the working state or the open map changed; the answer stops it. */
  subscribe(listener: () => void): () => void;
  /** Follows `map` until the answer detaches it or another map is attached. */
  attach(map: AgentActivityMap): () => void;
  /** A call came; the answer takes how it ended. */
  begin(tool: string, args: unknown, write: boolean): (end: AgentCallEnd) => void;
  /** The agent recorded a step on `history`. */
  wrote(history: History, states: AgentStepStates): void;
  switchedOff(): void;
}

/** The most calls the log keeps, and the longest note it keeps of one. Agent panel design values. */
export const MAX_LOGGED_CALLS = 50;
export const MAX_LOGGED_NOTE = 160;
/** The longest tool name the log keeps: a client may send any name, which the tools then refuse. */
const MAX_LOGGED_TOOL = 64;

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null;

const noteOf = (args: unknown): string => {
  const note = isRecord(args) ? args.note : undefined;
  return typeof note === 'string' ? note.slice(0, MAX_LOGGED_NOTE) : '';
};

/** The line of an applied write's answer that names its undo step, which a batch applied as an earlier
 *  dry run checked it carries though its call has no note. */
const APPLIED_NOTE = /^Applied \d+ ops? as one undo step: (.*)$/m;

const appliedNoteOf = (end: AgentCallEnd): string | null => {
  const text = end === 'threw' ? undefined : end.text;
  const note = text === undefined ? undefined : APPLIED_NOTE.exec(text)?.[1];
  return note === undefined ? null : note.slice(0, MAX_LOGGED_NOTE);
};

export function createAgentActivity(now: () => number = Date.now): AgentActivity {
  let calls: readonly AgentCallRow[] = [];
  /** The calls not answered yet, in the order they run: one at a time, the oldest first. */
  const pending: { stepped: boolean }[] = [];
  let open: { readonly map: AgentActivityMap; readonly anchor: AgentAnchor; stop(): void } | null = null;
  const listeners = new Set<() => void>();
  let told = false;
  /** Tells the listeners once per task, however many changes the task made. */
  const tell = (): void => {
    if (told) return;
    told = true;
    queueMicrotask(() => {
      told = false;
      for (const listener of listeners) listener();
    });
  };
  const detach = (): void => {
    open?.stop();
    open = null;
    tell();
  };
  return {
    get calls() {
      return calls;
    },
    get working() {
      return pending.length > 0;
    },
    steps: () => open?.anchor.steps() ?? null,
    rollBack() {
      const rolled = open?.anchor.rollBack() ?? null;
      if (rolled !== null) tell();
      return rolled;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    attach(map) {
      detach();
      // A player's edit changes the steps since the anchor, which only matter while one is held.
      const stop = map.listen(() => {
        if (listeners.size > 0 && open?.anchor.held === true) tell();
      });
      const attached = { map, anchor: createAgentAnchor(map.history), stop };
      open = attached;
      return () => {
        if (open === attached) detach();
      };
    },
    begin(tool, args, write) {
      const at = now();
      const note = write ? noteOf(args) : null;
      const dryRun = write && isRecord(args) && args.dry_run === true;
      const call = { stepped: false };
      pending.push(call);
      tell();
      return (end) => {
        pending.splice(pending.indexOf(call), 1);
        const outcome: AgentCallOutcome = call.stepped
          ? 'applied'
          : end === 'threw'
            ? 'failed'
            : end.isError
              ? 'refused'
              : dryRun
                ? 'checked'
                : 'unchanged';
        const row: AgentCallRow = {
          at,
          tool: tool.slice(0, MAX_LOGGED_TOOL),
          write:
            note === null
              ? null
              : { note: (outcome === 'applied' ? appliedNoteOf(end) : null) ?? note, outcome },
        };
        calls = [...calls.slice(1 - MAX_LOGGED_CALLS), row];
        tell();
      };
    },
    wrote(history, states) {
      const running = pending[0];
      if (running !== undefined) running.stepped = true;
      if (open?.map.history === history) open.anchor.wrote(states);
    },
    switchedOff() {
      calls = [];
      open?.anchor.clear();
      tell();
    },
  };
}

/** The page's activity, which its hosts record and its AI popover shows. */
export const pageAgentActivity: AgentActivity = createAgentActivity();
