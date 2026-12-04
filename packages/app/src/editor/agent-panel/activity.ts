import { button, element, setHidden, write } from '../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../i18n/editor/index.js';
import { bcp47Tag, countText } from '../../i18n/index.js';
import type { AgentActivity } from '../agent/activity.js';
import { noteLine } from '../controls/note.js';
import type { Popover } from '../controls/popover.js';
import type { ToastActions } from '../controls/toast.js';
import { type AgentLogLine, agentActivityView } from './activity-view.js';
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
 * the count of the agent's steps since the anchor with the rollback, and the newest calls. It draws
 * when the activity changes and the popover shows, and once as it opens.
 */
export function mountAgentActivity(deps: AgentActivityPartDeps): AgentActivityPart {
  const { words, activity, popover } = deps;
  const tag = deps.localeTag ?? bcp47Tag();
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
  for (const quiet of [rollback, heading, log]) quiet.hidden = true;
  part.append(rollback, heading, log);
  let drawnCalls: AgentActivity['calls'] | null = null;

  /** Draws the working line, and the rest while `open`: steps are counted only for a popover shown. */
  const draw = (open = popover.open): void => {
    const view = agentActivityView(
      { calls: activity.calls, working: activity.working, steps: open ? activity.steps() : null },
      words,
      tag,
    );
    setHidden(status, view.working === null);
    write(status, view.working ?? '');
    if (!open) return;
    setHidden(rollback, view.changed === null);
    write(changed, view.changed ?? '');
    setHidden(heading, view.log.length === 0);
    setHidden(log, view.log.length === 0);
    // The log is built anew only when a call was added or the log forgotten.
    if (drawnCalls === activity.calls) return;
    drawnCalls = activity.calls;
    log.replaceChildren(...view.log.map(logRow));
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

  const stop = activity.subscribe(() => draw());
  // The panel's listener runs before the shell's toggle, so the popover is drawn whole before it is
  // placed under its button.
  const opening = (): void => {
    if (!popover.open) draw(true);
  };
  deps.anchor.addEventListener('click', opening);
  draw();
  return {
    status,
    element: part,
    dispose() {
      stop();
      deps.anchor.removeEventListener('click', opening);
    },
  };
}
