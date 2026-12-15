import type { Renderer } from 'pixi.js';

/**
 * Hold the renderer's garbage-collection clock (`gc.now`) to whole milliseconds. Pixi stamps it on
 * every texture and buffer it binds, a few thousand times a frame; a fractional stamp boxes a fresh
 * heap number on each store, a whole one stores in place. Idle-time GC thresholds lose nothing at a
 * millisecond.
 *
 * Undocumented Pixi behaviour, verified on pixi.js 8.23, re-verify on a bump: `GCSystem` sets `now`
 * from `performance.now()` at init and before each render, and the bind paths read it per bind.
 */
export function holdGcClockToWholeMilliseconds(renderer: Renderer): void {
  const gc = renderer.gc;
  let now = Math.floor(gc.now);
  Object.defineProperty(gc, 'now', {
    configurable: true,
    enumerable: true,
    get: () => now,
    set: (ms: number) => {
      now = Math.floor(ms);
    },
  });
}
