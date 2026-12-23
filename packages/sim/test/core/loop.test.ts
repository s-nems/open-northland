import { describe, expect, it } from 'vitest';
import { FixedTimestep, MS_PER_TICK } from '../../src/core/loop.js';

describe('FixedTimestep', () => {
  it('interpolates between the slower sim ticks', () => {
    const loop = new FixedTimestep();
    let steps = 0;

    expect(loop.advance(MS_PER_TICK / 2, () => steps++)).toBeCloseTo(0.5);
    expect(loop.advance(MS_PER_TICK / 2, () => steps++)).toBeCloseTo(0);
    expect(steps).toBe(1);
  });

  it('counts the ticks the cap discards, so an undeliverable speed is visible', () => {
    const loop = new FixedTimestep(5);
    let steps = 0;

    // Twenty ticks of work in one frame: five run, the remaining backlog is dropped.
    loop.advance(MS_PER_TICK * 20, () => steps++);

    expect(steps).toBe(5);
    expect(loop.droppedTicks).toBe(15);
    expect(loop.maxSteps).toBe(5);
  });

  it('holds a refused run at one frame of owed ticks, and blames the frame rate for none of it', () => {
    const loop = new FixedTimestep(5);
    let accepted = false;
    const step = () => {
      if (!accepted) return false;
      ran++;
      return true;
    };
    let ran = 0;

    // A whole minute of frames while the session waits: nothing runs, and waiting is not a dropped tick.
    for (let frame = 0; frame < 3600; frame++) loop.advanceWhile(1000 / 60, step);
    expect(ran).toBe(0);
    expect(loop.droppedTicks).toBe(0);

    // The wait is made up over the following frames rather than banked and spent as a sprint.
    accepted = true;
    loop.advanceWhile(0, step);
    expect(ran).toBe(loop.maxSteps);
    loop.advanceWhile(0, step);
    expect(ran).toBe(loop.maxSteps);
    expect(loop.droppedTicks).toBe(0);
  });

  it('keeps only the owed ticks it is told to across a refusal, so the next frame runs one tick', () => {
    const loop = new FixedTimestep(5, 1);
    let accepted = false;
    let ran = 0;
    const step = () => {
      if (!accepted) return false;
      ran++;
      return true;
    };
    for (let frame = 0; frame < 120; frame++) loop.advanceWhile(1000 / 60, step);
    accepted = true;
    loop.advanceWhile(0, step);
    expect(ran).toBe(1);
    expect(loop.droppedTicks).toBe(0);
  });
});
