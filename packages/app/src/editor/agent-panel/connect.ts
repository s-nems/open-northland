import { formatMessage } from '@open-northland/i18n';
import type { ClaudeExtensionSave, DesktopEditorAgent } from '@open-northland/platform/desktop-bridge';
import { button, element, setAttribute, setHidden, write } from '@open-northland/ui/parts/dom';
import type { EditorMessages } from '../../i18n/editor/index.js';
import { noteLine } from '../controls/note.js';
import { keyboardFocusWithin, rowWalk } from '../controls/walk.js';
import { readAgentClient, storeAgentClient } from './client-memory.js';
import {
  AGENT_CLIENT_KINDS,
  AGENT_CLIENTS,
  type AgentClient,
  type ClientStep,
  clientSetup,
} from './clients.js';
import { codeBlock } from './code-block.js';

const FAILED_SAVE: ClaudeExtensionSave = { kind: 'failed' };

/** Ids of the client tabs and their panel, apart per popover. */
let connectPages = 0;

/** The button that saves the Claude Desktop extension, what the save said, and after a save the button
 *  that shows the saved file in the system file manager. */
function saveExtension(shell: DesktopEditorAgent, words: EditorMessages['agent']): HTMLElement {
  const block = element('div', 'editor-agent__saving');
  const save = button('on-button editor-agent__save');
  write(save, words.saveExtension);
  const said = element('div', 'editor-agent__said');
  const outcome = noteLine('', 'editor-note editor-agent__saved');
  outcome.setAttribute('role', 'status');
  const reveal = button('on-button editor-agent__reveal');
  write(reveal, words.showInFolder);
  setHidden(said, true);
  setHidden(reveal, true);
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
        if (text === null) return;
        setHidden(said, false);
        write(outcome, text);
        outcome.classList.toggle('editor-agent__saved--failed', saved.kind === 'failed');
        setHidden(reveal, saved.kind !== 'saved');
      });
  });
  // The shell answers false once the saved file is gone, and the button goes with it.
  reveal.addEventListener('click', () => {
    void shell
      .revealClaudeExtension()
      .catch(() => false)
      .then((shown) => {
        if (!shown) setHidden(reveal, true);
      });
  });
  said.append(outcome, reveal);
  block.append(save, said);
  return block;
}

function stepItem(step: ClientStep, shell: DesktopEditorAgent, words: EditorMessages['agent']): HTMLElement {
  const item = element('li', 'editor-agent__step');
  item.append(noteLine(step.text, 'editor-agent__step-text'));
  if (step.kind === 'say' && step.warning !== undefined)
    item.append(noteLine(step.warning, 'editor-note editor-agent__warn'));
  if (step.kind === 'code') item.append(codeBlock(step.code, words));
  else if (step.kind === 'save') item.append(saveExtension(shell, words));
  else if (step.kind === 'ask') {
    const examples = element('ul', 'editor-agent__examples');
    for (const example of step.examples) {
      const quoted = element('q', 'editor-agent__example');
      write(quoted, example);
      const line = element('li', 'editor-agent__example-line');
      line.append(quoted);
      examples.append(line);
    }
    item.append(examples, noteLine(step.ready, 'editor-note editor-agent__ready'));
  }
  return item;
}

export interface ConnectPage {
  readonly element: HTMLElement;
  /** Show the chosen client's steps for the server at `address`. */
  show(address: string): void;
}

/**
 * „Połącz”: a tab per client, grouped by where it runs, and the chosen client's numbered steps with what
 * to paste. The pick is remembered in this browser.
 */
export function createConnectPage(shell: DesktopEditorAgent, words: EditorMessages['agent']): ConnectPage {
  connectPages += 1;
  const idPrefix = `editor-agent-${connectPages}`;
  const page = element('div', 'editor-agent__connect');
  const picker = element('div', 'editor-agent__clients');
  picker.setAttribute('role', 'tablist');
  picker.setAttribute('aria-label', words.clientsLabel);
  const steps = element('div', 'editor-agent__steps');
  steps.setAttribute('role', 'tabpanel');
  steps.id = `${idPrefix}-steps`;
  // The panel scrolls on its own, so the keyboard can reach it.
  steps.tabIndex = 0;

  const tabs = new Map<AgentClient, HTMLButtonElement>();
  for (const kind of AGENT_CLIENT_KINDS) {
    const group = element('div', 'editor-agent__group');
    const name = element('span', 'editor-agent__group-name');
    name.setAttribute('aria-hidden', 'true');
    write(name, words.kinds[kind]);
    const chips = element('div', 'editor-agent__chips');
    for (const client of AGENT_CLIENTS) {
      if (client.kind !== kind) continue;
      const tab = button('on-button editor-agent__client');
      tab.setAttribute('role', 'tab');
      tab.id = `${idPrefix}-${client.id}`;
      tab.dataset.agentClient = client.id;
      setAttribute(tab, 'aria-controls', steps.id);
      write(tab, client.name ?? words.otherClient);
      tab.addEventListener('click', () => pick(client.id));
      tabs.set(client.id, tab);
      chips.append(tab);
    }
    group.append(name, chips);
    picker.append(group);
  }

  let chosen = readAgentClient();
  let address: string | null = null;
  const draw = (): void => {
    for (const [id, tab] of tabs) {
      setAttribute(tab, 'aria-selected', String(id === chosen));
      setAttribute(tab, 'tabindex', id === chosen ? '0' : '-1');
    }
    setAttribute(steps, 'aria-labelledby', `${idPrefix}-${chosen}`);
    if (address === null) return;
    const setup = clientSetup(chosen, address, words.clients);
    const list = element('ol', 'editor-agent__step-list');
    list.append(...setup.steps.map((step) => stepItem(step, shell, words)));
    steps.replaceChildren(
      list,
      ...(setup.note === null ? [] : [noteLine(setup.note, 'editor-note editor-agent__tip')]),
    );
    steps.scrollTop = 0;
  };
  const pick = (client: AgentClient): void => {
    if (client === chosen) return;
    chosen = client;
    storeAgentClient(client);
    draw();
  };

  // A tab the mouse focused leaves the arrows to the map.
  const keyboardFocused = keyboardFocusWithin(picker);
  picker.addEventListener('keydown', (event) => {
    if (!keyboardFocused(event)) return;
    const order = AGENT_CLIENTS.map(({ id }) => id);
    const index = rowWalk(event.key, order.indexOf(chosen), order.length);
    const to = index === null ? undefined : order[index];
    if (to === undefined) return;
    event.preventDefault();
    pick(to);
    tabs.get(to)?.focus();
  });

  draw();
  page.append(picker, steps);
  return {
    element: page,
    show(next) {
      if (next === address) return;
      address = next;
      draw();
    },
  };
}
