import type { MatchOutcome } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import { createMatchProgress } from '../../../../src/view/runtime/match/progress.js';

type Deps = Parameters<typeof createMatchProgress>[0];

function match(over: Partial<Deps> = {}) {
  const outcomes = new Map<number, MatchOutcome>();
  const progress = createMatchProgress({
    host: {
      matchOutcome: (seat) => outcomes.get(seat) ?? 'undecided',
      matchRanking: () => [],
    },
    localPlayer: 0,
    participants: [0, 1],
    sharedClock: false,
    playersDecided: undefined,
    localWatcher: false,
    replayUntilTick: undefined,
    ...over,
  });
  return { progress, outcomes };
}

describe('createMatchProgress', () => {
  it("keeps a room's figures back until every seat is decided, and shows them for good after", () => {
    expect(match().progress.over()).toBe(true);
    const { progress, outcomes } = match({ sharedClock: true });
    outcomes.set(0, 'defeat');
    expect(progress.over()).toBe(false);
    outcomes.set(1, 'victory');
    expect(progress.over()).toBe(true);
    outcomes.clear();
    expect(progress.over()).toBe(true);
  });

  it("shows a room's figures once its people are decided while machines play on", () => {
    let decided = false;
    const { progress } = match({ sharedClock: true, playersDecided: () => decided });
    expect(progress.over()).toBe(false);
    decided = true;
    expect(progress.over()).toBe(true);
  });

  it('ends a local watch once, on the last verdict or at the end of the recording', () => {
    const { progress, outcomes } = match({ localWatcher: true });
    expect(progress.watchEnds(1)).toBe(false);
    outcomes.set(0, 'defeat').set(1, 'victory');
    // The verdicts are asked for once a tick.
    expect([1, 2, 3].map((tick) => progress.watchEnds(tick))).toEqual([false, true, false]);

    const recording = match({ localWatcher: true, replayUntilTick: 10 }).progress;
    expect([9, 10, 11].map((tick) => recording.watchEnds(tick))).toEqual([false, true, false]);
  });

  it('never ends the watch of a player, whose own verdict says the result', () => {
    const { progress, outcomes } = match();
    outcomes.set(0, 'defeat').set(1, 'victory');
    expect(progress.watchEnds(5)).toBe(false);
  });
});
