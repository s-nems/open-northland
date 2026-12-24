import type { ReportError, ReportLog, ReportTrigger } from '@open-northland/data';

/** Something went wrong that a bug report should describe. */
export interface Problem {
  readonly trigger: ReportTrigger;
  readonly error?: ReportError;
  /** The game stopped for good with it: the dialog always shows, whatever the session's limits. */
  readonly fatal?: boolean;
  /** Its error was reported already, under another thread: it may change what the dialog shows, but
   *  sends nothing. */
  readonly reported?: boolean;
  /** The game goes on and the player is needed in it: no dialog, only the report sent by itself. */
  readonly quiet?: boolean;
  /** Facts the report's `perf` carries, such as a freeze's length. */
  readonly facts?: Readonly<Record<string, unknown>>;
  /** A problem recorded apart from the current page's capture, by a previous page or the desktop
   *  shell: the report keeps its id and time, and its log stands in for the current page's. */
  readonly earlier?: {
    readonly id: string;
    readonly at: string;
    /** It happened before this page started, so the dialog says so. The shell's record of this page's
     *  own hang or GPU restart is no previous session's. */
    readonly previousSession: boolean;
    readonly log?: ReportLog;
    readonly route?: { readonly entry: string; readonly params: Readonly<Record<string, string>> };
  };
}

export type ProblemSink = (problem: Problem) => void;

let sink: ProblemSink | null = null;
const waiting: Problem[] = [];

/** Hand a problem to the report flow; problems raised before it is installed wait for it. */
export function reportProblem(problem: Problem): void {
  if (sink === null) waiting.push(problem);
  else sink(problem);
}

export function setProblemSink(next: ProblemSink): void {
  sink = next;
  for (const problem of waiting.splice(0)) next(problem);
}
