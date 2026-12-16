// @vitest-environment jsdom

import type {
  EditorAgentReply,
  EditorAgentStatus,
  ShellEditorAgent,
} from '@open-northland/platform/desktop-bridge';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  answerEditorAgent,
  attachEditorAgentHost,
  EDITOR_LEAVE_GRACE_MS,
  type EditorAgentHost,
  HOST_OPENING_WAIT_MS,
  holdOpeningMap,
  logEditorAgentCalls,
  onEditorAgentOff,
  serveEditorAgent,
} from '../../../src/view/platform/editor-agent.js';

const PORT = 52847;
const ON: EditorAgentStatus = { enabled: true, port: PORT, defaultPort: PORT };
const OFF: EditorAgentStatus = { enabled: false, port: null, defaultPort: PORT };

// Fake timers throughout, so the moment a closed map waits before the shell hears of it ends in its test.
beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.runOnlyPendingTimers();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const ANSWER: EditorAgentReply = { text: 'answered', isError: false };
const HOST: EditorAgentHost = { call: async () => ANSWER };
const NO_MAP = /^noMap {2}No map is open/;
const OPENING: EditorAgentReply = {
  text: 'mapOpening  The editor is still opening a map. Call again in a moment.',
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
    const map = opening();
    const release = attachEditorAgentHost(map.pending);
    const reply = answerEditorAgent('get_map_overview', {});
    await vi.advanceTimersByTimeAsync(HOST_OPENING_WAIT_MS / 2);
    map.ready();
    expect(await reply).toEqual(ANSWER);
    release();
  });

  it('tells the agent to call again when the map takes longer to open than the wait', async () => {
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

describe('the call log', () => {
  it("logs each call as it comes and as it ends, the page's own refusals included, while a log is set", async () => {
    const logged: string[] = [];
    const stop = logEditorAgentCalls((name) => {
      logged.push(`came ${name}`);
      return (end) => logged.push(`${name} ${end === 'threw' ? 'threw' : (end.text.split('  ')[0] ?? '')}`);
    });
    await answerEditorAgent('read_script', {});
    const map = opening();
    const releaseOpening = attachEditorAgentHost(map.pending);
    const waited = answerEditorAgent('get_map_overview', {});
    expect(logged.at(-1)).toBe('came get_map_overview');
    await vi.advanceTimersByTimeAsync(HOST_OPENING_WAIT_MS);
    await waited;
    releaseOpening();
    const releaseFailing = attachEditorAgentHost(
      Promise.resolve({
        call: async () => {
          throw new Error('broken');
        },
      }),
    );
    expect((await answerEditorAgent('apply_edits', {})).text).toMatch(/^internal {2}/);
    releaseFailing();
    stop();
    await answerEditorAgent('read_script', {});
    expect(logged).toEqual([
      'came read_script',
      'read_script noMap',
      'came get_map_overview',
      'get_map_overview mapOpening',
      'came apply_edits',
      'apply_edits threw',
    ]);
  });
});

/** A shell that records what the page tells it of the editor; `tell` sends it a status. */
function stubShell(): { shell: ShellEditorAgent; told: boolean[]; tell(status: EditorAgentStatus): void } {
  const told: boolean[] = [];
  let listener: (status: EditorAgentStatus) => void = () => undefined;
  const shell: ShellEditorAgent = {
    serve: vi.fn(),
    editorOpen: (open) => told.push(open),
    status: async () => OFF,
    setEnabled: async (on) => (on ? ON : OFF),
    saveClaudeExtension: async () => ({ kind: 'cancelled' }),
    revealClaudeExtension: async () => false,
    subscribe(next) {
      listener = next;
      return () => undefined;
    },
  };
  vi.stubGlobal('desktop', { editorAgent: shell });
  return { shell, told, tell: (status) => listener(status) };
}

describe('the editor as the shell hears of it', () => {
  it('is open while a map is open or being opened, and closed a moment after the last one closes', async () => {
    const { told } = stubShell();
    const releaseOpening = holdOpeningMap();
    const releaseSession = attachEditorAgentHost(Promise.resolve(HOST));
    releaseOpening();
    expect(told).toEqual([true]);
    releaseSession();
    releaseSession();
    await vi.advanceTimersByTimeAsync(EDITOR_LEAVE_GRACE_MS - 1);
    expect(told).toEqual([true]);
    await vi.advanceTimersByTimeAsync(1);
    expect(told).toEqual([true, false]);
  });

  it('stays open across a map switch: the next map opens before the moment ends', async () => {
    const { told } = stubShell();
    const first = attachEditorAgentHost(Promise.resolve(HOST));
    first();
    const next = holdOpeningMap();
    await vi.advanceTimersByTimeAsync(EDITOR_LEAVE_GRACE_MS);
    expect(told).toEqual([true]);
    next();
    await vi.advanceTimersByTimeAsync(EDITOR_LEAVE_GRACE_MS);
    expect(told).toEqual([true, false]);
  });

  it("hands a call made while the map opens to its session's host", async () => {
    const held = holdOpeningMap();
    const reply = answerEditorAgent('get_map_overview', {});
    const session = opening();
    const release = attachEditorAgentHost(session.pending);
    held();
    session.ready();
    expect(await reply).toEqual(ANSWER);
    release();
  });
});

describe('serveEditorAgent', () => {
  it('tells the page each time the player switches the agent off, never while it stays off', async () => {
    const { shell, tell } = stubShell();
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
