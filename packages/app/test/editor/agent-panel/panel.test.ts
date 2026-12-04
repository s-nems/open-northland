// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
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
afterEach(() => document.body.replaceChildren());

/** The panel of a shell whose switch is on and whose save dialog ends with `saves` in turn. */
async function openPanel(saves: readonly (ClaudeExtensionSave | Error)[]) {
  const saveClaudeExtension = vi.fn(async () => {
    const next = saves[saveClaudeExtension.mock.calls.length - 1];
    if (next instanceof Error || next === undefined) throw next ?? new Error('no answer');
    return next;
  });
  const shell: DesktopEditorAgent = {
    serve: vi.fn(),
    status: async () => ON,
    setEnabled: async () => ON,
    subscribe: () => () => undefined,
    saveClaudeExtension,
  };
  const frame = document.body.appendChild(document.createElement('div'));
  const anchor = frame.appendChild(document.createElement('button'));
  const panel = createAgentPanel({ words, anchor, frame, shell, toast: vi.fn(), scale: () => 1 });
  await vi.waitFor(() => expect(panel.popover.body.querySelector('.editor-agent__save')).not.toBeNull());
  const save = panel.popover.body.querySelector<HTMLButtonElement>('.editor-agent__save');
  const outcome = panel.popover.body.querySelector<HTMLElement>('.editor-agent__saved');
  if (save === null || outcome === null) throw new Error('no Claude Desktop block');
  return { save, outcome, saveClaudeExtension };
}

describe('the Claude Desktop block', () => {
  it('saves the extension through the shell and names the saved file', async () => {
    const { save, outcome, saveClaudeExtension } = await openPanel([
      { kind: 'saved', name: 'northland-editor.mcpb' },
    ]);
    expect(save.textContent).toBe(words.saveExtension);
    expect(outcome.hidden).toBe(true);
    save.click();
    await vi.waitFor(() => expect(outcome.hidden).toBe(false));
    expect(saveClaudeExtension).toHaveBeenCalledOnce();
    expect(outcome.textContent).toBe('Saved northland-editor.mcpb.');
  });

  it('says nothing after a cancel and warns after a failure, the shell refusing included', async () => {
    const { save, outcome } = await openPanel([{ kind: 'cancelled' }, new Error('Refused')]);
    save.click();
    await vi.waitFor(() => expect(save.getAttribute('aria-busy')).toBe('false'));
    expect(outcome.hidden).toBe(true);
    save.click();
    await vi.waitFor(() => expect(outcome.hidden).toBe(false));
    expect(outcome.textContent).toBe(words.extensionFailed);
    expect(outcome.classList.contains('editor-agent__saved--failed')).toBe(true);
  });
});
