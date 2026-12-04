import { type Change, createHistory, type History } from '@open-northland/editor/history';
import { describe, expect, it, vi } from 'vitest';
import {
  type AgentActivityMap,
  createAgentActivity,
  MAX_LOGGED_CALLS,
  MAX_LOGGED_NOTE,
} from '../../../src/editor/agent/activity.js';

const change = (): Change => ({
  stage: 'rules',
  subMap: null,
  name: { key: 'rules.steps.agent', params: {} },
  apply: () => undefined,
  revert: () => undefined,
  bytes: 1,
});

/** An open map over a fresh history, which never tells a change. */
const openMap = (history: History = createHistory()): AgentActivityMap => ({
  history,
  listen: () => () => undefined,
});

/** One step the agent records on `history`, told to `activity` as the host tells it. */
function agentStep(activity: ReturnType<typeof createAgentActivity>, history: History): void {
  const before = history.state;
  history.record(change());
  activity.wrote(history, { before, after: history.state });
}

describe('the agent activity of the page', () => {
  it('tells how each call ended: a step, nothing changed, a refusal or a failure of the host, a read too', () => {
    const activity = createAgentActivity(() => 0);
    const map = openMap();
    activity.attach(map);
    const write = (end: Parameters<ReturnType<typeof activity.begin>>[0], steps: boolean): void => {
      const ended = activity.begin('apply_edits', { note: 'n' }, true);
      if (steps) agentStep(activity, map.history);
      ended(end);
    };
    write({ isError: false }, true);
    write({ isError: false }, false);
    write({ isError: true }, false);
    write('threw', false);
    for (const end of [{ isError: false }, { isError: true }, 'threw'] as const)
      activity.begin('read_script', {}, false)(end);
    expect(activity.calls.map((row) => row.outcome)).toEqual([
      'applied',
      'unchanged',
      'refused',
      'failed',
      'read',
      'refused',
      'failed',
    ]);
  });

  it('labels a dry run a check, and names an applied batch by its answer, a checked one without a note included', () => {
    const activity = createAgentActivity(() => 0);
    const map = openMap();
    activity.attach(map);
    activity.begin(
      'apply_edits',
      { note: 'Gather wood', dry_run: true, ops: [] },
      true,
    )({
      isError: false,
      text: 'map "m" | scope main\nDry run: nothing was applied.\napply it as checked: {"apply": "t1"}',
    });
    const ended = activity.begin('apply_edits', { apply: 't1' }, true);
    agentStep(activity, map.history);
    ended({ isError: false, text: 'map "m" | scope main\nApplied 2 ops as one undo step: Gather wood' });
    activity.begin('apply_edits', { note: 'Refused', dry_run: true }, true)({ isError: true, text: 'no' });
    expect(activity.calls.map(({ note, outcome }) => ({ note, outcome }))).toEqual([
      { note: 'Gather wood', outcome: 'checked' },
      { note: 'Gather wood', outcome: 'applied' },
      { note: 'Refused', outcome: 'refused' },
    ]);
  });

  it('keeps the newest calls only, a clipped note and nothing else of the arguments', () => {
    const activity = createAgentActivity(() => 0);
    for (let at = 0; at <= MAX_LOGGED_CALLS; at += 1)
      activity.begin(`read_${at}`, { ids: ['r1'] }, false)({ isError: false });
    activity.begin(
      'apply_edits',
      { note: 'x'.repeat(MAX_LOGGED_NOTE + 1), ops: [] },
      true,
    )({ isError: true });
    activity.begin('apply_edits', { note: 7 }, true)({ isError: true });
    expect(activity.calls).toHaveLength(MAX_LOGGED_CALLS);
    expect(activity.calls[0]?.tool).toBe('read_3');
    expect(activity.calls.slice(-2)).toEqual([
      { at: 0, tool: 'apply_edits', outcome: 'refused', note: 'x'.repeat(MAX_LOGGED_NOTE) },
      { at: 0, tool: 'apply_edits', outcome: 'refused', note: '' },
    ]);
  });

  it('works while a call is answered and tells its listeners once per task', async () => {
    const activity = createAgentActivity();
    const listener = vi.fn();
    activity.subscribe(listener);
    const ended = activity.begin('read_script', {}, false);
    expect(activity.working).toBe(true);
    await Promise.resolve();
    expect(listener).toHaveBeenCalledOnce();
    ended({ isError: false });
    activity.begin('read_script', {}, false)({ isError: false });
    await Promise.resolve();
    expect([activity.working, listener.mock.calls.length]).toEqual([false, 2]);
  });

  it('ends a call that came before the switch went off unheard: no row, no step, no anchor', () => {
    const activity = createAgentActivity(() => 0);
    const map = openMap();
    activity.attach(map);
    const late = activity.begin('apply_edits', { note: 'Before the switch' }, true);
    activity.switchedOff();
    expect(activity.working).toBe(false);
    agentStep(activity, map.history);
    late({ isError: false });
    expect([activity.calls, activity.steps()]).toEqual([[], null]);
    // A call of the new chat logs and anchors as ever.
    const next = activity.begin('apply_edits', { note: 'After it' }, true);
    agentStep(activity, map.history);
    next({ isError: false });
    expect(activity.calls.map(({ outcome, note }) => [outcome, note])).toEqual([['applied', 'After it']]);
    expect(activity.steps()).toEqual({ agent: 1, player: 0 });
  });

  it('lets the anchor go when another map is attached, and keeps the log', () => {
    const activity = createAgentActivity();
    const first = openMap();
    activity.attach(first);
    activity.begin('apply_edits', { note: 'n' }, true)({ isError: false });
    agentStep(activity, first.history);
    expect(activity.steps()).toEqual({ agent: 1, player: 0 });
    const second = openMap();
    activity.attach(second);
    // A step told of a map no longer attached anchors nothing.
    agentStep(activity, first.history);
    expect([activity.steps(), activity.calls.length]).toEqual([null, 1]);
  });
});
