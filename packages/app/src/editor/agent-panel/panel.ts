import { button, element, setAttribute, setHidden, setTip, write } from '../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../i18n/editor/index.js';
import { formatMessage } from '../../i18n/index.js';
import { downloadPage } from '../../update/outdated.js';
import {
  type ClaudeExtensionSave,
  type DesktopEditorAgent,
  desktopEditorAgent,
  type EditorAgentStatus,
} from '../../view/platform/editor-agent.js';
import { type AgentActivity, pageAgentActivity } from '../agent/activity.js';
import { noteLine } from '../controls/note.js';
import { createPopover, type Popover } from '../controls/popover.js';
import type { ToastActions } from '../controls/toast.js';
import { mountAgentActivity } from './activity.js';
import { type AgentPanelView, agentPanelView } from './view.js';
import './agent-panel.css';

/** How long a copy button says it copied. */
const COPIED_MS = 1600;

export interface AgentPanelDeps {
  readonly words: EditorMessages['agent'];
  /** The top bar's AI button, which this fills and whose popover it is. */
  readonly anchor: HTMLButtonElement;
  readonly frame: HTMLElement;
  /** The shell's server; null in a browser, where the panel only says the desktop version has it. */
  readonly shell?: DesktopEditorAgent | null;
  /** Shows a passing note with its actions, as the shell's toasts do. */
  readonly toast: (text: string, actions?: ToastActions) => void;
  /** The interface scale of the editor's plane, which the rollback's dialog takes. */
  readonly scale: () => number;
  /** What the agent did on this page; the page's own unless said. */
  readonly activity?: AgentActivity;
}

export interface AgentPanel {
  readonly popover: Popover;
  dispose(): void;
}

/** A block of code to paste with its copy button; a copy the page may not make selects the code and
 *  says so, so the player copies it by hand. */
function codeBlock(code: string, words: EditorMessages['agent']): HTMLElement {
  const box = element('div', 'editor-agent__code');
  const text = element('pre', 'editor-agent__text');
  write(text, code);
  // Both labels share one cell, so the button keeps its width when it says it copied.
  const copy = button('on-button editor-agent__copy');
  const idle = element('span', 'editor-agent__copy-idle');
  write(idle, words.copy);
  const done = element('span', 'editor-agent__copy-done');
  write(done, words.copied);
  copy.append(idle, done);
  const failed = noteLine(words.copyFailed, 'editor-note editor-agent__copy-failed');
  failed.setAttribute('role', 'status');
  setHidden(failed, true);
  let timer: ReturnType<typeof setTimeout> | null = null;
  copy.addEventListener('click', () => {
    const shown = (): void => {
      copy.dataset.copied = 'true';
      if (timer !== null) clearTimeout(timer);
      timer = setTimeout(() => delete copy.dataset.copied, COPIED_MS);
    };
    const refused = (): void => {
      setHidden(failed, false);
      const range = document.createRange();
      range.selectNodeContents(text);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
    };
    const clipboard = navigator.clipboard as Clipboard | undefined;
    if (clipboard === undefined) refused();
    else clipboard.writeText(code).then(shown, refused);
  });
  box.append(text, copy, failed);
  return box;
}

const FAILED_SAVE: ClaudeExtensionSave = { kind: 'failed' };

/** Claude Desktop runs local servers over stdio only: the shell saves an extension whose proxy finds
 *  the game's server by its settings, so it outlasts a changed port. */
function claudeDesktopBlock(shell: DesktopEditorAgent, words: EditorMessages['agent']): HTMLElement {
  const block = element('div', 'editor-agent__client');
  const save = button('on-button editor-agent__save');
  write(save, words.saveExtension);
  const outcome = noteLine('', 'editor-note editor-agent__saved');
  outcome.setAttribute('role', 'status');
  setHidden(outcome, true);
  // Never disabled, which would take the keyboard out of the popover: a press while saving waits.
  let saving = false;
  save.addEventListener('click', () => {
    if (saving) return;
    saving = true;
    setAttribute(save, 'aria-busy', 'true');
    void shell
      .saveClaudeExtension()
      .catch(() => FAILED_SAVE)
      .then((saved) => {
        saving = false;
        setAttribute(save, 'aria-busy', 'false');
        const text =
          saved.kind === 'saved'
            ? formatMessage(words.extensionSaved, { name: saved.name })
            : saved.kind === 'failed'
              ? words.extensionFailed
              : null;
        setHidden(outcome, text === null);
        write(outcome, text ?? '');
        outcome.classList.toggle('editor-agent__saved--failed', saved.kind === 'failed');
      });
  });
  block.append(noteLine(words.claudeDesktop, 'editor-agent__caption'), save, outcome);
  return block;
}

/**
 * The AI button's popover: the switch, what switching on allows, the address and each client's ready
 * configuration while on, a changed address or a failure said under the switch. A browser shows only
 * that the connection needs the desktop version.
 */
export function createAgentPanel(deps: AgentPanelDeps): AgentPanel {
  const { words, anchor } = deps;
  const shell = deps.shell === undefined ? desktopEditorAgent() : deps.shell;
  const mark = element('span', 'editor-agent__mark');
  const label = element('span', 'editor-agent__label');
  write(label, words.button);
  anchor.append(mark, label);
  const popover = createPopover(deps.frame, anchor, 'editor-agent__panel', words.title);
  const body = popover.body;

  const notice = noteLine('', 'editor-note editor-agent__notice');
  notice.setAttribute('role', 'status');
  const live = element('div', 'editor-agent__live');
  /** The address the live part shows; rebuilt only when it changes, so a focused copy button stays. */
  let liveAddress: string | null = null;

  const show = (view: AgentPanelView): void => {
    anchor.dataset.state = view.state;
    setAttribute(anchor, 'aria-label', view.name);
    setTip(anchor, view.name);
    setHidden(notice, view.notice === null);
    write(notice, view.notice ?? '');
    notice.classList.toggle(
      'editor-agent__notice--warning',
      view.state === 'moved' || view.state === 'failed',
    );
    if (view.address === liveAddress) return;
    liveAddress = view.address;
    if (view.address === null) {
      live.replaceChildren();
      return;
    }
    const heading = noteLine(words.address, 'editor-agent__heading');
    const clients = view.snippets.map(({ client, code }) => {
      const block = element('div', 'editor-agent__client');
      block.append(noteLine(words[client], 'editor-agent__caption'), codeBlock(code, words));
      return block;
    });
    live.replaceChildren(
      heading,
      codeBlock(view.address, words),
      ...clients,
      ...(shell === null ? [] : [claudeDesktopBlock(shell, words)]),
    );
  };

  if (shell === null) {
    const link = element('a', 'on-button editor-agent__download');
    link.href = downloadPage();
    link.target = '_blank';
    link.rel = 'noopener';
    write(link, words.download);
    body.append(notice, link);
    show(agentPanelView(null, words));
    return { popover, dispose: () => popover.dispose() };
  }

  const toggleRow = element('label', 'editor-agent__switch');
  const toggle = element('input', '');
  toggle.type = 'checkbox';
  toggle.setAttribute('role', 'switch');
  // Never disabled, which would take the keyboard out of the popover and close it: a press waits instead.
  let ready = false;
  setAttribute(toggle, 'aria-busy', 'true');
  toggle.addEventListener('click', (event) => {
    if (!ready) event.preventDefault();
  });
  const toggleText = element('span', '');
  write(toggleText, words.title);
  toggleRow.append(toggle, toggleText);
  const activity = mountAgentActivity({
    words: words.activity,
    activity: deps.activity ?? pageAgentActivity,
    popover,
    anchor,
    toast: deps.toast,
    scale: deps.scale,
  });
  body.append(
    toggleRow,
    activity.status,
    noteLine(words.allows, 'editor-note editor-agent__allows'),
    notice,
    activity.element,
    live,
  );

  let disposed = false;
  /** The answer of the newest change of the switch; an older one arriving later is not shown. */
  let asked = 0;
  const shown = (status: EditorAgentStatus): void => {
    if (disposed) return;
    const view = agentPanelView(status, words);
    toggle.checked = view.switchedOn === true;
    ready = true;
    setAttribute(toggle, 'aria-busy', 'false');
    show(view);
  };
  toggle.addEventListener('change', () => {
    asked += 1;
    const mine = asked;
    ready = false;
    setAttribute(toggle, 'aria-busy', 'true');
    void shell.setEnabled(toggle.checked).then(
      (status) => mine === asked && shown(status),
      () => void shell.status().then(shown),
    );
  });
  const stop = shell.subscribe(shown);
  // Until the shell answers, the button reads as off and the switch waits.
  show(agentPanelView({ enabled: false, port: null, defaultPort: 0 }, words));
  void shell.status().then(shown);
  return {
    popover,
    dispose() {
      disposed = true;
      stop();
      activity.dispose();
      popover.dispose();
    },
  };
}
