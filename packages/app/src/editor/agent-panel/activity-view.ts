import { countText } from '@open-northland/i18n';
import type { EditorMessages } from '../../i18n/editor/index.js';
import type { AgentCallOutcome, AgentCallRow } from '../agent/activity.js';
import type { AnchorSteps } from '../agent/anchor.js';

type ActivityWords = EditorMessages['agent']['activity'];

/** What a log entry was: reads answered, or a call by how it ended. */
export type AgentCallKind = 'read' | 'change' | 'check' | 'unchanged' | 'refused' | 'failed';

const CALL_KINDS: Readonly<Record<AgentCallOutcome, AgentCallKind>> = {
  read: 'read',
  applied: 'change',
  checked: 'check',
  unchanged: 'unchanged',
  refused: 'refused',
  failed: 'failed',
};

/** One entry of the call log as the popover shows it: a write, a refused or failed read, or a run of
 *  reads answered one after another. */
export interface AgentLogEntry {
  readonly kind: AgentCallKind;
  /** The time of the entry's newest call. */
  readonly time: string;
  /** The entry's tag: its kind, or how many reads the run holds. */
  readonly tag: string;
  /** The tool's name; a run of reads names each tool once, newest first. */
  readonly tool: string;
  /** A write's note as the agent wrote it; empty for reads and a write without one. */
  readonly note: string;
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

/** The call log as the popover shows it, newest first, reads answered in a row folded into one entry
 *  so the writes and the refusals stand out. */
export function agentLogEntries(
  calls: readonly AgentCallRow[],
  words: ActivityWords,
  time: CallTime,
  tag: string,
): readonly AgentLogEntry[] {
  const entries: AgentLogEntry[] = [];
  /** The run of reads being folded, newest first. */
  let reads: AgentCallRow[] = [];
  const foldReads = (): void => {
    const [newest] = reads;
    if (newest === undefined) return;
    const tools = [...new Set(reads.map(({ tool }) => tool))];
    entries.push({
      kind: 'read',
      time: time(newest.at),
      tag: reads.length === 1 ? words.kinds.read : countText(words.reads, reads.length, tag),
      tool: tools.join(', '),
      note: '',
    });
    reads = [];
  };
  for (let index = calls.length - 1; index >= 0; index--) {
    const call = calls[index];
    if (call === undefined) continue;
    if (call.outcome === 'read') {
      reads.push(call);
      continue;
    }
    foldReads();
    const kind = CALL_KINDS[call.outcome];
    entries.push({ kind, time: time(call.at), tag: words.kinds[kind], tool: call.tool, note: call.note });
  }
  foldReads();
  return entries;
}

/** The rollback's question: how many steps it undoes and, where the player's steps lie between, how
 *  many are theirs; then which changes count and how to bring the steps back. */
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
    notes: [words.since, words.restoreHint],
  };
}
