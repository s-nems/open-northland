// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  answerEditorAgent,
  attachEditorAgentHost,
  type DesktopEditorAgent,
  type EditorAgentHost,
  type EditorAgentReply,
  type EditorAgentStatus,
  HOST_OPENING_WAIT_MS,
  onEditorAgentOff,
  serveEditorAgent,
} from '../../../src/view/platform/editor-agent.js';

const PORT = 52847;
const ON: EditorAgentStatus = { enabled: true, port: PORT, defaultPort: PORT };
const OFF: EditorAgentStatus = { enabled: false, port: null, defaultPort: PORT };

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const ANSWER: EditorAgentReply = { text: 'answered', isError: false };
const HOST: EditorAgentHost = { call: async () => ANSWER };
const NO_MAP = /^noMap {2}No map is open/;
const OPENING: EditorAgentReply = {
  text: 'The editor is still opening a map. Call again in a moment.',
  isError: true,
};

/** A host that is still being opened, until `ready` or `closed` says how its opening ended. */
function opening(): {
  pending: Promise<EditorAgentHost | null>;
  ready(): void;
  closed(): void;
} {
  let settle: (host: EditorAgentHost | null) => void = () => undefined;
  const pending = new Promise<EditorAgentHost | null>((resolve) => {
    settle = resolve;
  });
  return { pending, ready: () => settle(HOST), closed: () => settle(null) };
}

describe('answerEditorAgent', () => {
  it('says no map is open while no editor session is', async () => {
    expect((await answerEditorAgent('get_map_overview', {})).text).toMatch(NO_MAP);
  });

  it('waits for a map being opened, and answers from its host once it takes calls', async () => {
    vi.useFakeTimers();
    const map = opening();
    const release = attachEditorAgentHost(map.pending);
    const reply = answerEditorAgent('get_map_overview', {});
    await vi.advanceTimersByTimeAsync(HOST_OPENING_WAIT_MS / 2);
    map.ready();
    expect(await reply).toEqual(ANSWER);
    release();
  });

  it('tells the agent to call again when the map takes longer to open than the wait', async () => {
    vi.useFakeTimers();
    const map = opening();
    const release = attachEditorAgentHost(map.pending);
    const reply = answerEditorAgent('get_map_overview', {});
    await vi.advanceTimersByTimeAsync(HOST_OPENING_WAIT_MS);
    expect(await reply).toEqual(OPENING);
    release();
  });

  it('follows a map switch: a map closed while opening hands the call to the one opened next', async () => {
    const first = opening();
    const releaseFirst = attachEditorAgentHost(first.pending);
    const reply = answerEditorAgent('get_map_overview', {});
    const next = opening();
    const releaseNext = attachEditorAgentHost(next.pending);
    releaseFirst();
    first.closed();
    next.ready();
    expect(await reply).toEqual(ANSWER);
    releaseNext();
    expect((await answerEditorAgent('get_map_overview', {})).text).toMatch(NO_MAP);
  });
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
