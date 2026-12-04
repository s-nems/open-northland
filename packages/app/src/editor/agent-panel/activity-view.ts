import type { EditorMessages } from '../../i18n/editor/index.js';
import { countText } from '../../i18n/index.js';
import type { AgentCallOutcome, AgentCallRow } from '../agent/activity.js';
import type { AnchorSteps } from '../agent/anchor.js';

type ActivityWords = EditorMessages['agent']['activity'];

/** One row of the call log as the popover shows it. */
export interface AgentLogLine {
  readonly time: string;
  readonly tool: string;
  /** A write's note as the agent wrote it, and how the write ended; null for a read. */
  readonly write: {
    readonly note: string;
    readonly outcome: AgentCallOutcome;
    readonly said: string;
  } | null;
}

export interface AgentActivityView {
  /** The header's line while a call is answered, else null. */
  readonly working: string | null;
  /** How many steps the agent made since the anchor; null while the popover offers no rollback. */
  readonly changed: string | null;
}

/** Formats a call's time, in ms of the page's clock. */
export type CallTime = (at: number) => string;

const callTimes = new Map<string, CallTime>();
/** The one formatter of call times in the language of `tag`, shared by every popover of the page. */
export function callTime(tag: string): CallTime {
  let time = callTimes.get(tag);
  if (time === undefined) {
    const format = new Intl.DateTimeFormat(tag, { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    time = (at) => format.format(at);
    callTimes.set(tag, time);
  }
  return time;
}

/** What the popover's header and rollback show of the agent's activity. */
export function agentActivityView(
  activity: { readonly working: boolean; readonly steps: AnchorSteps | null },
  words: ActivityWords,
  tag: string,
): AgentActivityView {
  const { steps } = activity;
  return {
    working: activity.working ? words.working : null,
    changed: steps === null ? null : countText(words.changed, steps.agent, tag),
  };
}

/** The call log as the popover shows it, newest first. */
export function agentLogLines(
  calls: readonly AgentCallRow[],
  words: ActivityWords,
  time: CallTime,
): readonly AgentLogLine[] {
  return calls
    .map(
      ({ at, tool, write }): AgentLogLine => ({
        time: time(at),
        tool,
        write: write === null ? null : { ...write, said: words.outcomes[write.outcome] },
      }),
    )
    .reverse();
}

/** The rollback's question: how many steps it undoes and, where the player's steps lie between, how
 *  many are theirs; then what a chat is and how to bring the steps back. */
export function rollbackQuestion(
  steps: AnchorSteps,
  words: ActivityWords['rollback'],
  tag: string,
): { readonly title: string; readonly counts: readonly string[]; readonly notes: readonly string[] } {
  return {
    title: words.title,
    counts: [
      countText(words.undoes, steps.agent + steps.player, tag),
      ...(steps.player > 0 ? [countText(words.yours, steps.player, tag)] : []),
    ],
    notes: [words.chat, words.restoreHint],
  };
}
