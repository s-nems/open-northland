import { expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ frame: (_now: number): void => undefined }));
vi.mock('@open-northland/client-shell/runtime/raf-loop', () => ({
  startRafLoop: (frame: (now: number) => void) => {
    state.frame = frame;
    return { stop: () => undefined };
  },
}));

import { createFogGates } from '../../../src/view/projections/index.js';
import type { FrameLoopDeps } from '../../../src/view/runtime/frame-loop.js';

// Test files share one module registry, so the fake above only reaches `frame-loop.ts` when that
// module is imported into a registry cleared of the real raf loop.
vi.resetModules();
const { startFrameLoop } = await import('../../../src/view/runtime/frame-loop.js');

it('polls confirmed finish when an adopted terminal save advances zero ticks and emits no events', () => {
  const afterPoll = new Error('stop before rendering');
  const finished = vi.fn();
  const onEvents = vi.fn();
  let confirmed: number | null = null;
  const driver = { paused: true, advance: vi.fn(() => 0) };
  startFrameLoop({
    deps: {
      app: {},
      renderer: { setPaused: vi.fn() },
      host: {
        snapshot: () => {
          throw afterPoll;
        },
      },
      cameraCtl: { update: vi.fn() },
      params: new URLSearchParams(),
      sharedClock: true,
      confirmedMatchEnd: () => confirmed,
      onEvents,
    },
    driver,
    fpsLimit: null,
    fogGates: createFogGates(),
    onMatchEnd: finished,
    pointer: () => null,
    syncViewport: vi.fn(),
  } as unknown as FrameLoopDeps);
  expect(() => state.frame(100)).toThrow(afterPoll);
  expect(finished).not.toHaveBeenCalled();
  confirmed = 35;
  expect(() => state.frame(116)).toThrow(afterPoll);
  expect(finished).toHaveBeenCalledOnce();
  expect(onEvents).not.toHaveBeenCalled();
});

it('stops the clock on a handover tick, except while a recording plays', () => {
  const afterTick = new Error('stop before rendering');
  const pausesOf = (replayPlayback: boolean): boolean[] => {
    const pauses: boolean[] = [];
    startFrameLoop({
      deps: {
        app: {},
        renderer: { setPaused: vi.fn() },
        host: {
          tick: 1,
          tickEvents: () => [{ kind: 'missionVideo', sequence: 1 }],
          snapshot: () => {
            throw afterTick;
          },
        },
        cameraCtl: { update: vi.fn() },
        params: new URLSearchParams(),
        replayPlayback,
      },
      driver: {
        setPaused: (paused: boolean) => pauses.push(paused),
        advance: (_elapsed: number, onTick: () => void) => {
          onTick();
          return 0;
        },
      },
      fpsLimit: null,
      fogGates: createFogGates(),
      pointer: () => null,
      syncViewport: vi.fn(),
    } as unknown as FrameLoopDeps);
    expect(() => state.frame(100)).toThrow(afterTick);
    return pauses;
  };
  expect(pausesOf(false)).toEqual([true]);
  expect(pausesOf(true)).toEqual([]);
});

it('does not touch camera, snapshot or renderer after a driver error disposes the current view', () => {
  let disposed = false;
  const cameraUpdate = vi.fn();
  const snapshot = vi.fn();
  const setPaused = vi.fn();
  const render = vi.fn();
  const loop = startFrameLoop({
    deps: {
      app: {},
      renderer: { setPaused, update: render },
      host: { snapshot },
      cameraCtl: { update: cameraUpdate },
      params: new URLSearchParams(),
    },
    driver: {
      advance: () => {
        disposed = true;
        loop.stop();
        return 0;
      },
    },
    fpsLimit: null,
    fogGates: createFogGates(),
    isDisposed: () => disposed,
    pointer: () => null,
    syncViewport: vi.fn(),
  } as unknown as FrameLoopDeps);
  state.frame(100);
  expect(cameraUpdate).not.toHaveBeenCalled();
  expect(snapshot).not.toHaveBeenCalled();
  expect(setPaused).not.toHaveBeenCalled();
  expect(render).not.toHaveBeenCalled();
});
