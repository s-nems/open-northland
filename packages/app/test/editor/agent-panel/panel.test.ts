// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createAgentActivity } from '../../../src/editor/agent/activity.js';
import { createAgentPanel } from '../../../src/editor/agent-panel/panel.js';
import { type EditorMessages, loadEditorMessages } from '../../../src/i18n/editor/index.js';
import type {
  ClaudeExtensionSave,
  DesktopEditorAgent,
  EditorAgentStatus,
} from '../../../src/view/platform/editor-agent.js';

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
const tab = (client: string): HTMLButtonElement => find(`[data-agent-client="${client}"]`);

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

  it('drops the folder button once the shell has no saved file to show', async () => {
    await mountPanel([{ kind: 'saved', name: 'northland-editor.mcpb' }], false);
    find<HTMLButtonElement>('.editor-agent__save').click();
    const reveal = find<HTMLButtonElement>('.editor-agent__reveal');
    await vi.waitFor(() => expect(reveal.hidden).toBe(false));
    reveal.click();
    await vi.waitFor(() => expect(reveal.hidden).toBe(true));
  });

  it('says nothing after a cancel and warns after a failure, the shell refusing included', async () => {
    await mountPanel([{ kind: 'cancelled' }, new Error('Refused')]);
    const save = find<HTMLButtonElement>('.editor-agent__save');
    const said = find('.editor-agent__said');
    save.click();
    await vi.waitFor(() => expect(save.getAttribute('aria-busy')).toBe('false'));
    expect(said.hidden).toBe(true);
    save.click();
    await vi.waitFor(() => expect(said.hidden).toBe(false));
    const outcome = find('.editor-agent__saved');
    expect(outcome.textContent).toBe(words.extensionFailed);
    expect(outcome.classList.contains('editor-agent__saved--failed')).toBe(true);
    expect(find('.editor-agent__reveal').hidden).toBe(true);
  });

  it('ends with what to ask in the chat, the requests quoted', async () => {
    await mountPanel();
    const examples = [...document.querySelectorAll('.editor-agent__step:last-child q')];
    expect(examples.map((quoted) => quoted.textContent)).toEqual(words.clients.chat.examples);
  });
});

describe('the client tabs', () => {
  it('open on Claude Desktop, show the picked client at the address and remember the pick', async () => {
    await mountPanel();
    expect(tab('claudeDesktop').getAttribute('aria-selected')).toBe('true');
    tab('cursor').click();
    expect([tab('cursor').getAttribute('aria-selected'), tab('cursor').tabIndex]).toEqual(['true', 0]);
    expect(tab('claudeDesktop').tabIndex).toBe(-1);
    expect(find('.editor-agent__steps').textContent).toContain(`"url": "http://127.0.0.1:${PORT}/mcp"`);
    expect(document.querySelector('.editor-agent__save')).toBeNull();
    document.body.replaceChildren();
    await mountPanel();
    expect(tab('cursor').getAttribute('aria-selected')).toBe('true');
  });
});

describe('the pages', () => {
  const selectedPage = (): string | null =>
    document.querySelector('.editor-agent__pages-tabs [aria-selected="true"]')?.textContent ?? null;

  it('open on how to connect until the agent called, then on its activity', async () => {
    const { anchor, activity } = await mountPanel();
    anchor.click();
    expect(selectedPage()).toBe(words.pages.connect);
    anchor.click();
    activity.begin('read_script', {}, false)({ isError: false });
    anchor.click();
    expect(selectedPage()).toBe(`${words.pages.activity}1`);
    expect(find('.editor-agent__activity').hidden).toBe(false);
    expect(find('.editor-agent__connect').hidden).toBe(true);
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

describe('the help', () => {
  it('unfolds the explanation beside the title without touching the switch', async () => {
    await mountPanel();
    const toggle = find<HTMLInputElement>('.editor-agent__toggle');
    const help = find<HTMLButtonElement>('.editor-agent__help-toggle');
    const text = find('.editor-agent__help');
    expect([text.hidden, help.getAttribute('aria-expanded')]).toEqual([true, 'false']);
    help.click();
    expect([text.hidden, help.getAttribute('aria-expanded'), toggle.checked]).toEqual([false, 'true', true]);
    expect(text.textContent).toBe(words.help.join(''));
    help.click();
    expect(text.hidden).toBe(true);
  });
});

describe('the popover', () => {
  it('stays open when the server stops while a control under the address had the focus', async () => {
    const { panel, anchor, announce } = await mountPanel();
    anchor.click();
    tab('cursor').focus();
    announce({ enabled: true, port: null, defaultPort: PORT, failed: 'portsTaken' });
    expect(panel.popover.body.hidden).toBe(false);
    expect(document.activeElement).toBe(panel.popover.body);
  });
});
