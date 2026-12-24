import type { SessionClock } from '@open-northland/lockstep';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_GAME_SPEED_CONTROL,
  effectiveGameSpeedSpec,
  gameSpeedSpec,
  nextRunningSpeed,
  toggleGameSpeedPause,
} from '../../../src/hud/tool-panel/game-speed.js';
import { createSpeedControl } from '../../../src/hud/tool-panel/speed-control.js';
import { applyGameSpeed } from '../../../src/view/game-tool-panel.js';

/** A session clock that only records what the speed control asks of it. */
function testClock(speed: number): SessionClock & { readonly state: { paused: boolean; speed: number } } {
  const state = { paused: false, speed };
  return {
    state,
    get paused() {
      return state.paused;
    },
    get speed() {
      return state.speed;
    },
    setPaused: (paused) => {
      state.paused = paused;
    },
    setSpeed: (next) => {
      state.speed = next;
    },
  };
}

describe('game-speed', () => {
  it('P toggles pause, remembering and restoring the running speed', () => {
    expect(DEFAULT_GAME_SPEED_CONTROL).toEqual({ running: 'normal', paused: false });
    const paused = toggleGameSpeedPause({ running: 'fast', paused: false });
    expect(paused).toEqual({ running: 'fast', paused: true });
    expect(effectiveGameSpeedSpec(paused).tickMultiplier).toBe(0);
    const resumed = toggleGameSpeedPause(paused);
    expect(resumed).toEqual({ running: 'fast', paused: false });
    expect(effectiveGameSpeedSpec(resumed).tickMultiplier).toBe(2);
  });

  it('a pause toggle never overwrites the loop multiplier', () => {
    const clock = testClock(0.5);
    applyGameSpeed(clock, gameSpeedSpec('paused'), 'pause-toggle');
    expect(clock.state).toEqual({ paused: true, speed: 0.5 });
    applyGameSpeed(clock, gameSpeedSpec('normal'), 'pause-toggle');
    expect(clock.state).toEqual({ paused: false, speed: 0.5 });
    applyGameSpeed(clock, gameSpeedSpec('fast'), 'cycle');
    expect(clock.state).toEqual({ paused: false, speed: 2 });
  });
});

describe('speed control', () => {
  function mount(seed: number, held: () => boolean = () => false) {
    const clock = testClock(seed);
    const shown: string[] = [];
    const control = createSpeedControl({
      onSpeedChange: (spec, cause) => applyGameSpeed(clock, spec, cause),
      onShow: (c) => shown.push(`${c.running}${c.paused ? '/paused' : ''}`),
      held,
      clockPaused: () => clock.paused,
    });
    return { clock, shown, control };
  }

  it('leaves the clock alone when the session’s rules refuse the change', () => {
    const clock = testClock(1);
    const refused: string[] = [];
    const control = createSpeedControl({
      onSpeedChange: (spec, cause) => applyGameSpeed(clock, spec, cause),
      onShow: () => undefined,
      refuses: (change) => {
        refused.push(change);
        return change !== 'resume';
      },
      clockPaused: () => clock.paused,
    });
    expect([control.togglePause(), control.cycleRunning()]).toEqual([false, false]);
    expect(clock.state).toEqual({ paused: false, speed: 1 });
    clock.setPaused(true);
    expect([control.togglePause(), clock.paused]).toEqual([true, false]);
    expect(refused).toEqual(['pause', 'speed', 'resume']);
  });

  it('lights the pause while the clock stands, and shows the choice again once it runs', () => {
    const { clock, shown, control } = mount(1);
    control.refresh();
    clock.setPaused(true); // a hold stops the clock; the player chose nothing
    control.refresh();
    control.refresh(); // nothing moved since: nothing to show again
    clock.setPaused(false); // the hold released, restoring the clock as it was
    control.refresh();
    expect(shown).toEqual(['normal', 'normal/paused', 'normal']);
  });

  it('keeps a pause the player chose after a hold over it releases', () => {
    const { clock, shown, control } = mount(1);
    control.togglePause();
    clock.setPaused(true); // the hold, over a clock already paused
    control.refresh();
    expect(shown).toEqual(['normal/paused']);
  });

  it('steps the speed key on from the shown speed, and from a clock stopped elsewhere back to ×1', () => {
    const { clock, control } = mount(1);
    control.setRunning('fast');
    clock.setPaused(true); // another member paused the relayed game
    expect(control.cycleRunning()).toBe(true);
    expect(clock.state).toEqual({ paused: false, speed: 1 });
    expect(control.cycleRunning()).toBe(true);
    expect(clock.state).toEqual({ paused: false, speed: 2 });
  });

  it('resumes with one press a clock stopped from elsewhere', () => {
    const { clock, control } = mount(1);
    clock.setPaused(true); // a sub-mission paused the session, not the bar
    control.refresh();
    expect(control.togglePause()).toBe(true);
    expect(clock.state).toEqual({ paused: false, speed: 1 });
  });

  it('refuses every press while a window holds the game paused, and takes them again after', () => {
    let held = true;
    const { clock, shown, control } = mount(1, () => held);
    // The hold paused the clock itself; a segment press must not run the game behind the window.
    clock.setPaused(true);
    expect(control.setRunning('faster')).toBe(false);
    expect(control.togglePause()).toBe(false);
    expect(clock.state).toEqual({ paused: true, speed: 1 });
    expect(shown).toEqual([]);
    held = false;
    expect(control.setRunning('faster')).toBe(true);
    expect(clock.state).toEqual({ paused: false, speed: 3 });
  });

  it('resuming at the remembered segment only flips the pause, so a fractional seed survives', () => {
    const { clock, control } = mount(0.5);
    control.togglePause();
    expect(clock.state).toEqual({ paused: true, speed: 0.5 });
    control.setRunning('normal');
    expect(clock.state).toEqual({ paused: false, speed: 0.5 });
  });
});

describe('the speed key', () => {
  it('cycles ×1, ×2, ×3 and back, and resumes a pause at ×1', () => {
    expect(nextRunningSpeed({ running: 'normal', paused: false })).toBe('fast');
    expect(nextRunningSpeed({ running: 'fast', paused: false })).toBe('faster');
    expect(nextRunningSpeed({ running: 'faster', paused: false })).toBe('normal');
    expect(nextRunningSpeed({ running: 'faster', paused: true })).toBe('normal');
  });
});
