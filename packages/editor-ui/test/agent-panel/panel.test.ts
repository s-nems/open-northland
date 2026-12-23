// @vitest-environment jsdom

import type {
  ClaudeExtensionSave,
  DesktopEditorAgent,
  EditorAgentStatus,
} from '@open-northland/platform/desktop-bridge';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createAgentActivity } from '../../src/agent/activity.js';
import { createAgentPanel } from '../../src/agent-panel/panel.js';
import { type EditorMessages, loadEditorMessages } from '../../src/i18n/index.js';

const PORT = 52847;
const ON: EditorAgentStatus = { enabled: true, port: PORT, defaultPort: PORT };
let words: EditorMessages['agent'];
beforeAll(async () => {
  words = (await loadEditorMessages('eng')).agent;
});
afterEach(() => {
  document.body.replaceChildren();
  localStorage.clear();
});

/** The panel of a shell whose switch is on and whose save dialog ends with `saves` in turn, drawn
 *  once the shell answered. */
async function mountPanel(saves: readonly (ClaudeExtensionSave | Error)[] = [], revealed = true) {
  const listeners = new Set<(status: EditorAgentStatus) => void>();
  const saveClaudeExtension = vi.fn(async () => {
    const next = saves[saveClaudeExtension.mock.calls.length - 1];
    if (next instanceof Error || next === undefined) throw next ?? new Error('no answer');
    return next;
  });
  const revealClaudeExtension = vi.fn(async () => revealed);
  const shell: DesktopEditorAgent = {
    serve: vi.fn(),
    status: async () => ON,
    setEnabled: async () => ON,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    saveClaudeExtension,
    revealClaudeExtension,
  };
  const activity = createAgentActivity();
  const frame = document.body.appendChild(document.createElement('div'));
  const anchor = frame.appendChild(document.createElement('button'));
  const panel = createAgentPanel({ words, anchor, frame, shell, toast: vi.fn(), scale: () => 1, activity });
  anchor.addEventListener('click', () => panel.popover.toggle());
  await vi.waitFor(() => expect(panel.popover.body.querySelector('.editor-agent__text')).not.toBeNull());
  const announce = (status: EditorAgentStatus): void => {
    for (const listener of listeners) listener(status);
  };
  return { panel, anchor, activity, saveClaudeExtension, revealClaudeExtension, announce };
}

function find<T extends HTMLElement = HTMLElement>(selector: string): T {
  const found = document.querySelector<T>(selector);
  if (found === null) throw new Error(`no ${selector}`);
  return found;
}

describe('the Claude Desktop tab', () => {
  it('saves the extension through the shell, names the saved file and shows it in its folder', async () => {
    const { saveClaudeExtension, revealClaudeExtension } = await mountPanel([
      { kind: 'saved', name: 'northland-editor.mcpb' },
    ]);
    const save = find<HTMLButtonElement>('.editor-agent__save');
    const said = find('.editor-agent__said');
    const reveal = find<HTMLButtonElement>('.editor-agent__reveal');
    expect(save.textContent).toBe(words.saveExtension);
    expect(said.hidden).toBe(true);
    save.click();
    await vi.waitFor(() => expect(said.hidden).toBe(false));
    expect(saveClaudeExtension).toHaveBeenCalledOnce();
    expect(find('.editor-agent__saved').textContent).toBe('Saved northland-editor.mcpb.');
    expect([reveal.hidden, reveal.textContent]).toEqual([false, words.showInFolder]);
    reveal.click();
    expect(revealClaudeExtension).toHaveBeenCalledOnce();
    await Promise.resolve();
    expect(reveal.hidden).toBe(false);
  });
});

describe('the switch', () => {
  it('shows the failed state and takes a press again when the shell answers no status', async () => {
    const shell: DesktopEditorAgent = {
      serve: vi.fn(),
      status: () => Promise.reject(new Error('the shell is gone')),
      setEnabled: () => Promise.reject(new Error('the shell is gone')),
      subscribe: () => () => undefined,
      saveClaudeExtension: async () => ({ kind: 'cancelled' }),
      revealClaudeExtension: async () => false,
    };
    const frame = document.body.appendChild(document.createElement('div'));
    const anchor = frame.appendChild(document.createElement('button'));
    createAgentPanel({ words, anchor, frame, shell, toast: vi.fn(), scale: () => 1 });
    const toggle = find<HTMLInputElement>('.editor-agent__toggle');
    await vi.waitFor(() => expect(toggle.getAttribute('aria-busy')).toBe('false'));
    expect([anchor.dataset.state, toggle.checked]).toEqual(['failed', true]);
    toggle.click();
    expect(toggle.checked).toBe(false);
    await vi.waitFor(() => expect(toggle.getAttribute('aria-busy')).toBe('false'));
    expect([anchor.dataset.state, toggle.checked]).toEqual(['failed', true]);
  });
});
