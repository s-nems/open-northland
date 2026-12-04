import { afterEach, describe, expect, it, vi } from 'vitest';
import { type AgentCall, createAgentBridge } from '../../src/editor-agent/bridge.js';

const TIMEOUT_MS = 1000;
const live = (): AbortSignal => new AbortController().signal;

/** A bridge to a page that keeps what it was sent. */
function bridgeToPage() {
  const sent: AgentCall[] = [];
  const bridge = createAgentBridge((call) => {
    sent.push(call);
    return true;
  }, TIMEOUT_MS);
  return { bridge, sent };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('the editor agent bridge', () => {
  it('answers that the game is not ready until the page serves, without sending', async () => {
    const { bridge, sent } = bridgeToPage();
    const answer = await bridge.call('read_script', {}, live());
    expect(answer.isError).toBe(true);
    expect(answer.text).toMatch(/not ready/);
    expect(sent).toEqual([]);
  });

  it('sends one call at a time and resolves each with the page reply to its id', async () => {
    const { bridge, sent } = bridgeToPage();
    bridge.serve();
    const first = bridge.call('read_script', { scope: 'main' }, live());
    const second = bridge.call('apply_edits', { ops: [] }, live());
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    const [call] = sent;
    expect(call).toMatchObject({ name: 'read_script', args: { scope: 'main' } });
    bridge.reply({ id: (call?.id ?? 0) + 1, reply: { text: 'stray', isError: false } });
    bridge.reply({ id: call?.id, reply: { text: 'rules', isError: false } });
    expect(await first).toEqual({ text: 'rules', isError: false });
    await vi.waitFor(() => expect(sent).toHaveLength(2));
    bridge.reply({ id: sent[1]?.id, reply: { text: 42 } });
    expect((await second).text).toMatch(/did not arrive whole/);
  });

  it('answers a call in flight once the page goes, and refuses the next until it serves again', async () => {
    const { bridge, sent } = bridgeToPage();
    bridge.serve();
    const pending = bridge.call('apply_edits', {}, live());
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    bridge.pageGone();
    const answer = await pending;
    expect(answer.isError).toBe(true);
    expect(answer.text).toMatch(/may or may not have been applied.*request_id/);
    expect((await bridge.call('read_script', {}, live())).text).toMatch(/not ready/);
    expect(sent).toHaveLength(1);
  });

  it('gives up on a silent page after the timeout, telling the agent to check before retrying', async () => {
    vi.useFakeTimers();
    const { bridge, sent } = bridgeToPage();
    bridge.serve();
    const pending = bridge.call('apply_edits', {}, live());
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    await vi.advanceTimersByTimeAsync(TIMEOUT_MS);
    const answer = await pending;
    expect(answer.text).toMatch(/may still have been applied.*header.*request_id/);
    bridge.reply({ id: sent[0]?.id, reply: { text: 'late', isError: false } });
    const next = bridge.call('read_script', {}, live());
    await vi.waitFor(() => expect(sent).toHaveLength(2));
    bridge.reply({ id: sent[1]?.id, reply: { text: 'fresh', isError: false } });
    expect(await next).toEqual({ text: 'fresh', isError: false });
  });

  it('answers the call in flight and the waiting ones with the stop text, sending none of those waiting', async () => {
    const { bridge, sent } = bridgeToPage();
    bridge.serve();
    const running = bridge.call('apply_edits', {}, live());
    const waiting = bridge.call('apply_edits', {}, live());
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    const off = { text: 'switched off', isError: true };
    bridge.stop(off);
    expect(await running).toEqual(off);
    expect(await waiting).toEqual(off);
    expect(sent).toHaveLength(1);
    // A server started again serves its own calls.
    const next = bridge.call('read_script', {}, live());
    await vi.waitFor(() => expect(sent).toHaveLength(2));
    bridge.reply({ id: sent[1]?.id, reply: { text: 'rules', isError: false } });
    expect(await next).toEqual({ text: 'rules', isError: false });
  });

  it('drops a call whose client went away before it was sent', async () => {
    const { bridge, sent } = bridgeToPage();
    bridge.serve();
    const gone = new AbortController();
    gone.abort();
    expect((await bridge.call('apply_edits', {}, gone.signal)).isError).toBe(true);
    expect(sent).toEqual([]);
  });
});
