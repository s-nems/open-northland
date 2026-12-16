import { bcp47Tag, countText } from '@open-northland/i18n';
import { button, element, setHidden, write } from '@open-northland/ui/parts/dom';
import type { EditorMessages } from '../../i18n/editor/index.js';
import type { AgentActivity } from '../agent/activity.js';
import { noteLine } from '../controls/note.js';
import type { Popover } from '../controls/popover.js';
import type { ToastActions } from '../controls/toast.js';
import {
  type AgentLogEntry,
  agentActivityView,
  agentLogEntries,
  type CallTime,
  callTime,
} from './activity-view.js';
import { openRollbackDialog } from './rollback-dialog.js';
import './activity.css';

export interface AgentActivityPartDeps {
  readonly words: EditorMessages['agent']['activity'];
  readonly activity: AgentActivity;
  readonly popover: Popover;
  /** The AI button, which takes the keyboard back once the rollback's dialog closes. */
  readonly anchor: HTMLButtonElement;
  readonly toast: (text: string, actions?: ToastActions) => void;
  /** The interface scale of the editor's plane, which the dialog takes. */
  readonly scale: () => number;
  /** Called after the activity was drawn anew, as the popover opens and while it shows. */
  readonly drawn?: () => void;
  readonly localeTag?: string;
  /** Formats a call's time; the shared formatter of the locale by default. */
  readonly time?: CallTime;
}

export interface AgentActivityPart {
  /** The header's line while a call is answered. */
  readonly status: HTMLElement;
  /** „Aktywność”: the call log and, under it, the undo of the agent's changes. */
  readonly element: HTMLElement;
  /** How many calls the log holds now. */
  loggedCalls(): number;
  dispose(): void;
}

function logRow({ kind, time, tag, tool, note }: AgentLogEntry): HTMLElement {
  const row = element('li', 'editor-agent__call');
  row.dataset.kind = kind;
  const when = element('span', 'editor-agent__call-time');
  write(when, time);
  const said = element('span', 'editor-agent__call-tag');
  write(said, tag);
  const name = element('span', 'editor-agent__call-tool');
  write(name, tool);
  row.append(when, said, name);
  if (note === '') return row;
  const written = element('span', 'editor-agent__call-note');
  write(written, note);
  row.append(written);
  return row;
}

/**
 * The popover's part of the agent's activity: „Agent pracuje…” in the header while a call is answered,
 * the newest calls as a timeline, and the count of the agent's steps since the anchor with their undo.
 * It draws as the popover opens and follows the activity only while the popover shows, so a closed
 * one costs a player's stroke nothing.
 */
export function mountAgentActivity(deps: AgentActivityPartDeps): AgentActivityPart {
  const { words, activity, popover } = deps;
  const tag = deps.localeTag ?? bcp47Tag();
  const time = deps.time ?? callTime(tag);
  const status = element('span', 'editor-agent__working');
  status.setAttribute('role', 'status');
  const part = element('div', 'editor-agent__activity');
  const log = element('ol', 'editor-agent__log');
  log.setAttribute('aria-label', words.log);
  // The log scrolls on its own, so the keyboard can reach it.
  log.tabIndex = 0;
  const empty = noteLine(words.empty, 'editor-note editor-agent__empty');
  const rollback = element('div', 'editor-agent__rollback');
  const changed = noteLine('', 'editor-agent__changed');
  const back = button('on-button editor-agent__back');
  write(back, words.rollBack);
  rollback.append(changed, back);
  for (const quiet of [status, rollback, log]) quiet.hidden = true;
  part.append(empty, log, rollback);
  let drawnCalls: AgentActivity['calls'] | null = null;

  const draw = (): void => {
    const view = agentActivityView({ working: activity.working, steps: activity.steps() }, words, tag);
    setHidden(status, view.working === null);
    write(status, view.working ?? '');
    setHidden(rollback, view.changed === null);
    write(changed, view.changed ?? '');
    // The log is built anew only when a call was added or the log forgotten.
    if (drawnCalls !== activity.calls) {
      drawnCalls = activity.calls;
      const entries = agentLogEntries(activity.calls, words, time, tag);
      setHidden(empty, entries.length > 0);
      setHidden(log, entries.length === 0);
      log.replaceChildren(...entries.map(logRow));
    }
    deps.drawn?.();
  };
  /** Follows the activity from the popover's opening to the first change after it closed. */
  let following: (() => void) | null = null;
  const changedNow = (): void => {
    if (popover.open) draw();
    else {
      following?.();
      following = null;
    }
  };

  const rolledBack = (): void => {
    const rolled = activity.rollBack();
    if (rolled === null) return;
    const count = rolled.steps.agent + rolled.steps.player;
    const own = words.rollback;
    deps.toast(countText(own.done, count, tag), {
      label: own.restore,
      run: () => deps.toast(rolled.restore() ? countText(own.restored, count, tag) : own.restoreGone),
    });
  };
  back.addEventListener('click', () => {
    const steps = activity.steps();
    if (steps === null) return;
    popover.close();
    openRollbackDialog({
      words: words.rollback,
      steps,
      tag,
      scale: deps.scale(),
      confirm: rolledBack,
      closed: () => deps.anchor.focus(),
    });
  });

  // The panel's listener runs before the shell's toggle, so the popover is drawn whole before it is
  // placed under its button.
  const opening = (): void => {
    if (popover.open) return;
    draw();
    following ??= activity.subscribe(changedNow);
  };
  deps.anchor.addEventListener('click', opening);
  return {
    status,
    element: part,
    loggedCalls: () => activity.calls.length,
    dispose() {
      following?.();
      following = null;
      deps.anchor.removeEventListener('click', opening);
    },
  };
}
