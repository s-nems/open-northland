import { type Change, createHistory, type History } from '@open-northland/editor/history';
import { describe, expect, it } from 'vitest';
import { createAgentAnchor } from '../../../src/editor/agent/anchor.js';

const UNLIMITED = { maxSteps: Number.MAX_SAFE_INTEGER, maxBytes: Number.MAX_SAFE_INTEGER };

/** A map of one number per step: each step adds its own number, which undo takes away. */
function fakeMap() {
  const applied: number[] = [];
  const change = (value: number): Change => ({
    stage: 'rules',
    subMap: null,
    name: { key: 'rules.steps.agent', params: { note: String(value) } },
    apply: () => applied.push(value),
    revert: () => applied.splice(applied.lastIndexOf(value), 1),
    bytes: 1,
  });
  return { applied, change };
}

/** Records a step of `value` on `history`, applied as the editor applies one before recording it. */
function step(history: History, map: ReturnType<typeof fakeMap>, value: number) {
  const before = history.state;
  const change = map.change(value);
  change.apply();
  history.record(change);
  return { before, after: history.state };
}

describe('the agent anchor', () => {
  it('holds the state before the first agent step and counts the agent and player steps since', () => {
    const history = createHistory(UNLIMITED);
    const map = fakeMap();
    const anchor = createAgentAnchor(history);
    step(history, map, 1);
    expect(anchor.steps()).toBeNull();
    anchor.wrote(step(history, map, 2));
    step(history, map, 3);
    anchor.wrote(step(history, map, 4));
    expect(anchor.steps()).toEqual({ agent: 2, player: 1 });
    // The player's undo of the agent's newest step leaves one of its steps.
    history.undo();
    expect(anchor.steps()).toEqual({ agent: 1, player: 1 });
    history.redo();
    expect(anchor.steps()).toEqual({ agent: 2, player: 1 });
  });

  it('rolls everything since the anchor back as one gesture and restores it all', () => {
    const history = createHistory(UNLIMITED);
    const map = fakeMap();
    const anchor = createAgentAnchor(history);
    step(history, map, 1);
    anchor.wrote(step(history, map, 2));
    step(history, map, 3);
    anchor.wrote(step(history, map, 4));
    const rolled = anchor.rollBack();
    expect(rolled?.steps).toEqual({ agent: 2, player: 1 });
    expect(map.applied).toEqual([1]);
    expect([anchor.held, anchor.steps()]).toEqual([false, null]);
    expect(rolled?.restore()).toBe(true);
    expect(map.applied).toEqual([1, 2, 3, 4]);
    expect(anchor.steps()).toEqual({ agent: 2, player: 1 });
  });

  it('cannot restore once a new step dropped the redos', () => {
    const history = createHistory(UNLIMITED);
    const map = fakeMap();
    const anchor = createAgentAnchor(history);
    anchor.wrote(step(history, map, 1));
    const rolled = anchor.rollBack();
    step(history, map, 2);
    expect(rolled?.restore()).toBe(false);
    expect([map.applied, anchor.held]).toEqual([[2], false]);
  });

  it('offers nothing once the history can no longer undo to the anchor, and takes a new one at the next write', () => {
    const history = createHistory({ ...UNLIMITED, maxSteps: 2 });
    const map = fakeMap();
    const anchor = createAgentAnchor(history);
    anchor.wrote(step(history, map, 1));
    step(history, map, 2);
    expect(anchor.steps()).toEqual({ agent: 1, player: 1 });
    // A third step over the limit of two drops the state before the agent's step.
    step(history, map, 3);
    expect([anchor.held, anchor.steps(), anchor.rollBack()]).toEqual([true, null, null]);
    anchor.wrote(step(history, map, 4));
    expect(anchor.steps()).toEqual({ agent: 1, player: 0 });
  });

  it('offers nothing while the player undid past it or once the agent steps were undone and replaced', () => {
    const history = createHistory(UNLIMITED);
    const map = fakeMap();
    const anchor = createAgentAnchor(history);
    step(history, map, 1);
    anchor.wrote(step(history, map, 2));
    history.undo();
    history.undo();
    expect(anchor.steps()).toBeNull();
    history.redo();
    // The agent's step stands undone; a player's step drops it, leaving only the player's since.
    step(history, map, 3);
    expect(anchor.steps()).toBeNull();
  });

  it('anchors anew at a write when none of the agent steps since the anchor stands', () => {
    const history = createHistory(UNLIMITED);
    const map = fakeMap();
    const anchor = createAgentAnchor(history);
    anchor.wrote(step(history, map, 1));
    history.undo();
    // The player's own steps after undoing the agent's are no part of its chat.
    for (const value of [2, 3, 4]) step(history, map, value);
    anchor.wrote(step(history, map, 5));
    expect(anchor.steps()).toEqual({ agent: 1, player: 0 });
    anchor.rollBack();
    expect(map.applied).toEqual([2, 3, 4]);
  });

  it('lets the anchor go on clear', () => {
    const history = createHistory(UNLIMITED);
    const map = fakeMap();
    const anchor = createAgentAnchor(history);
    anchor.wrote(step(history, map, 1));
    anchor.clear();
    expect([anchor.held, anchor.steps()]).toEqual([false, null]);
    anchor.wrote(step(history, map, 2));
    expect(anchor.steps()).toEqual({ agent: 1, player: 0 });
  });
});
