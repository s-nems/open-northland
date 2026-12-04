// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  type DesktopEditorAgent,
  type EditorAgentStatus,
  onEditorAgentOff,
  serveEditorAgent,
} from '../../../src/view/platform/editor-agent.js';

const PORT = 52847;
const ON: EditorAgentStatus = { enabled: true, port: PORT, defaultPort: PORT };
const OFF: EditorAgentStatus = { enabled: false, port: null, defaultPort: PORT };

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('serveEditorAgent', () => {
  it('tells the page each time the player switches the agent off, never while it stays off', async () => {
    let tell: (status: EditorAgentStatus) => void = () => undefined;
    const shell: DesktopEditorAgent = {
      serve: vi.fn(),
      status: async () => OFF,
      setEnabled: async (on) => (on ? ON : OFF),
      saveClaudeExtension: async () => ({ kind: 'cancelled' }),
      subscribe(listener) {
        tell = listener;
        return () => undefined;
      },
    };
    vi.stubGlobal('desktop', { editorAgent: shell });
    const offs: number[] = [];
    const stop = onEditorAgentOff(() => offs.push(offs.length));
    serveEditorAgent();
    await Promise.resolve();
    expect(shell.serve).toHaveBeenCalledOnce();
    tell(OFF);
    tell(ON);
    tell(ON);
    tell(OFF);
    tell(OFF);
    expect(offs).toEqual([0]);
    stop();
    tell(ON);
    tell(OFF);
    expect(offs).toEqual([0]);
  });
});
