import { element, setAttribute, setHidden, setTip, write } from '@open-northland/ui/parts/dom';
import { desktopEditorAgent } from '@open-northland/world-view/platform/editor-agent';
import { downloadPage } from '@open-northland/world-view/update/outdated';
import type { EditorMessages } from '../../i18n/editor/index.js';
import { type AgentActivity, pageAgentActivity } from '../agent/activity.js';
import { noteLine } from '../controls/note.js';
import { createPopover, type Popover } from '../controls/popover.js';
import { createTabRow } from '../controls/tab-row.js';
import type { ToastActions } from '../controls/toast.js';
import { mountAgentActivity } from './activity.js';
import { codeBlock } from './code-block.js';
import { createConnectPage } from './connect.js';
import {
  AGENT_PANEL_PAGES,
  type AgentPanelPage,
  type AgentPanelView,
  agentPanelView,
  openingPage,
} from './view.js';
import './agent-panel.css';
import type { DesktopEditorAgent, EditorAgentStatus } from '@open-northland/platform/desktop-bridge';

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

/** The status shown when the shell answers none: a server that may run and did not say it started. */
const UNANSWERED: EditorAgentStatus = { enabled: true, port: null, defaultPort: 0, failed: 'notStarted' };

let helpIds = 0;

/** The „?” beside the title and the plain explanation it unfolds: the switch only lets an agent
 *  program connect, it brings no AI of its own. */
function helpDisclosure(words: EditorMessages['agent']) {
  helpIds += 1;
  const text = element('div', 'editor-agent__help');
  text.id = `editor-agent-help-${helpIds}`;
  text.append(...words.help.map((line) => noteLine(line, 'editor-agent__help-line')));
  setHidden(text, true);
  const button = element('button', 'editor-agent__help-toggle');
  button.type = 'button';
  write(button, '?');
  setAttribute(button, 'aria-label', words.helpButton);
  setAttribute(button, 'aria-controls', text.id);
  setAttribute(button, 'aria-expanded', 'false');
  setTip(button, words.helpButton);
  return { button, text };
}

/** The popover's head: its title (beside the switch where there is one) with its „?”, the
 *  explanation it unfolds, the state's line and a warning under it. */
function panelHead(words: EditorMessages['agent'], replaced: () => void) {
  const head = element('div', 'editor-agent__head');
  const title = element('span', 'editor-agent__title');
  write(title, words.title);
  const help = helpDisclosure(words);
  help.button.addEventListener('click', () => {
    const open = help.text.hidden;
    setHidden(help.text, !open);
    setAttribute(help.button, 'aria-expanded', String(open));
    replaced();
  });
  const summary = noteLine('', 'editor-agent__summary');
  summary.setAttribute('role', 'status');
  const warning = noteLine('', 'editor-agent__warning');
  warning.setAttribute('role', 'status');
  return { head, title, helpButton: help.button, helpText: help.text, summary, warning };
}

/**
 * The AI button's popover. A head with the switch, what the state allows and „Agent pracuje…” while a
 * call is answered; while the connection runs, the address with its copy button, then „Połącz” (a tab
 * per client with its steps) and „Aktywność” (the agent's calls and the undo of its changes). A browser
 * shows only that the connection needs the desktop version.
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
  // The unfolded explanation changes the height the popover was fitted to.
  const { head, title, helpButton, helpText, summary, warning } = panelHead(words, () => popover.place());

  const showState = (view: AgentPanelView): void => {
    anchor.dataset.state = view.state;
    body.dataset.state = view.state;
    setAttribute(anchor, 'aria-label', view.name);
    setTip(anchor, view.name);
    write(summary, view.summary);
    setHidden(warning, view.warning === null);
    write(warning, view.warning ?? '');
  };

  if (shell === null) {
    const link = element('a', 'on-button editor-agent__download');
    link.href = downloadPage();
    link.target = '_blank';
    link.rel = 'noopener';
    write(link, words.download);
    const titleRow = element('div', 'editor-agent__titlerow');
    titleRow.append(title, helpButton);
    head.append(titleRow, helpText, summary);
    body.append(head, link);
    showState(agentPanelView(null, words));
    return { popover, dispose: () => popover.dispose() };
  }

  const toggleRow = element('label', 'editor-agent__switch');
  const toggle = element('input', 'on-switch editor-agent__toggle');
  toggle.type = 'checkbox';
  toggle.setAttribute('role', 'switch');
  // Never disabled, which would take the keyboard out of the popover and close it: a press waits instead.
  let ready = false;
  setAttribute(toggle, 'aria-busy', 'true');
  toggle.addEventListener('click', (event) => {
    if (!ready) event.preventDefault();
  });
  toggleRow.append(toggle, title);

  let page: AgentPanelPage = 'connect';
  const pageRow = createTabRow(AGENT_PANEL_PAGES, words.pages, words.title, (picked) => showPage(picked));
  pageRow.element.classList.add('editor-agent__pages-tabs');
  const connect = createConnectPage(shell, words);
  const activity = mountAgentActivity({
    words: words.activity,
    activity: deps.activity ?? pageAgentActivity,
    popover,
    anchor,
    toast: deps.toast,
    scale: deps.scale,
    drawn: () => showPage(page),
  });
  const panels: Readonly<Record<AgentPanelPage, HTMLElement>> = {
    connect: connect.element,
    activity: activity.element,
  };
  for (const id of AGENT_PANEL_PAGES) {
    panels[id].setAttribute('role', 'tabpanel');
    panels[id].setAttribute('aria-label', words.pages[id]);
  }
  const showPage = (next: AgentPanelPage): void => {
    page = next;
    pageRow.update(page, { connect: null, activity: activity.loggedCalls() || null });
    for (const id of AGENT_PANEL_PAGES) setHidden(panels[id], id !== page);
  };
  // Before the shell's toggle: each opening shows what the agent did once it called.
  anchor.addEventListener('click', () => {
    if (!popover.open) showPage(openingPage(activity.loggedCalls()));
  });

  const addressRow = element('div', 'editor-agent__address');
  const addressLabel = element('span', 'editor-agent__address-label');
  write(addressLabel, words.address);
  const pages = element('div', 'editor-agent__pages');
  pages.append(connect.element, activity.element);
  const live = element('div', 'editor-agent__live');
  live.append(addressRow, pageRow.element, pages);
  const titleRow = element('div', 'editor-agent__titlerow');
  titleRow.append(toggleRow, helpButton);
  const headRow = element('div', 'editor-agent__headrow');
  headRow.append(titleRow, activity.status);
  head.append(headRow, helpText, summary, warning);
  body.append(head, live);
  /** The address the live part shows; rebuilt only when it changes, so a focused copy button stays. */
  let liveAddress: string | null = null;

  const show = (view: AgentPanelView): void => {
    showState(view);
    // A focused control vanishing would take the focus out of the popover and close it.
    if (view.address === null && live.contains(document.activeElement)) body.focus();
    setHidden(live, view.address === null);
    if (view.address !== liveAddress) {
      liveAddress = view.address;
      if (view.address !== null) {
        addressRow.replaceChildren(
          addressLabel,
          codeBlock(view.address, words, 'editor-agent__address-code'),
        );
        connect.show(view.address);
      }
    }
    // The address and its pages coming or going change the height the popover was fitted to.
    popover.place();
  };
  showPage(page);

  let disposed = false;
  /** The answer of the newest change of the switch; an older one arriving later is not shown. */
  let asked = 0;
  const shown = (status: EditorAgentStatus): void => {
    if (disposed) return;
    const view = agentPanelView(status, words);
    toggle.checked = view.switchedOn === true;
    setAttribute(toggle, 'aria-checked', String(toggle.checked));
    ready = true;
    setAttribute(toggle, 'aria-busy', 'false');
    show(view);
  };
  /** Shows the shell's status, or the failed state when the shell answers none: the switch then
   *  takes a press again, and the server may run though the panel cannot say so. */
  const askStatus = (): void => void shell.status().then(shown, () => shown(UNANSWERED));
  toggle.addEventListener('change', () => {
    asked += 1;
    const mine = asked;
    ready = false;
    setAttribute(toggle, 'aria-busy', 'true');
    setAttribute(toggle, 'aria-checked', String(toggle.checked));
    void shell.setEnabled(toggle.checked).then(
      (status) => mine === asked && shown(status),
      () => mine === asked && askStatus(),
    );
  });
  const stop = shell.subscribe(shown);
  // Until the shell answers, the button reads as off and the switch waits.
  show(agentPanelView({ enabled: false, port: null, defaultPort: 0 }, words));
  askStatus();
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
