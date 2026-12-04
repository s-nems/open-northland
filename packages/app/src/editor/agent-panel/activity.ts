import { button, element, setHidden, write } from '../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../i18n/editor/index.js';
import { bcp47Tag, countText } from '../../i18n/index.js';
import type { AgentActivity } from '../agent/activity.js';
import { noteLine } from '../controls/note.js';
import type { Popover } from '../controls/popover.js';
import type { ToastActions } from '../controls/toast.js';
import {
  type AgentLogLine,
  agentActivityView,
  agentLogLines,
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
  readonly localeTag?: string;
  /** Formats a call's time; the shared formatter of the locale by default. */
  readonly time?: CallTime;
}

export interface AgentActivityPart {
  /** The header's line while a call is answered. */
  readonly status: HTMLElement;
  /** The rollback and the call log. */
  readonly element: HTMLElement;
  dispose(): void;
}

function logRow({ time, tool, write: written }: AgentLogLine): HTMLElement {
  const row = element('li', 'editor-agent__call');
  const when = element('span', 'editor-agent__call-time');
  write(when, time);
  const name = element('span', 'editor-agent__call-tool');
  write(name, tool);
  row.append(when, name);
  if (written === null) return row;
  const said = element('span', `editor-agent__call-outcome editor-agent__call-outcome--${written.outcome}`);
  write(said, written.said);
  row.append(said);
  if (written.note === '') return row;
  const note = element('span', 'editor-agent__call-note');
  write(note, written.note);
  row.append(note);
  return row;
}

/**
 * The popover's part of the agent's activity: „Agent pracuje…” in the header while a call is answered,
 * the count of the agent's steps since the anchor with the rollback, and the newest calls. It draws as
 * the popover opens and follows the activity only while the popover shows, so a closed one costs a
 * player's stroke nothing.
 */
export function mountAgentActivity(deps: AgentActivityPartDeps): AgentActivityPart {
  const { words, activity, popover } = deps;
  const tag = deps.localeTag ?? bcp47Tag();
  const time = deps.time ?? callTime(tag);
  const status = element('span', 'editor-agent__working');
  status.setAttribute('role', 'status');
  const part = element('div', 'editor-agent__activity');
  const rollback = element('div', 'editor-agent__rollback');
  const changed = noteLine('', 'editor-agent__changed');
  const back = button('on-button editor-agent__back');
  write(back, words.rollBack);
  rollback.append(changed, back);
  const heading = noteLine(words.log, 'editor-agent__heading');
  const log = element('ol', 'editor-agent__log');
  for (const quiet of [status, rollback, heading, log]) quiet.hidden = true;
  part.append(rollback, heading, log);
  let drawnCalls: AgentActivity['calls'] | null = null;

  const draw = (): void => {
    const view = agentActivityView({ working: activity.working, steps: activity.steps() }, words, tag);
    setHidden(status, view.working === null);
    write(status, view.working ?? '');
    setHidden(rollback, view.changed === null);
    write(changed, view.changed ?? '');
    // The log is built anew only when a call was added or the log forgotten.
    if (drawnCalls === activity.calls) return;
    drawnCalls = activity.calls;
    const lines = agentLogLines(activity.calls, words, time);
    setHidden(heading, lines.length === 0);
    setHidden(log, lines.length === 0);
    log.replaceChildren(...lines.map(logRow));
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
    dispose() {
      following?.();
      following = null;
      deps.anchor.removeEventListener('click', opening);
    },
  };
}
