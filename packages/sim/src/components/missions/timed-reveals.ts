import type { World } from '../../ecs/world.js';
import { defineWorldSingleton } from '../../ecs/world-singleton.js';
import type { HalfCellNode } from '../../nav/halfcell.js';

/** A script's reveal that lasts: the hexagon of `range` map points around `point` stays in `player`'s
 *  sight until tick `untilTick`. */
export interface TimedReveal {
  readonly player: number;
  readonly point: HalfCellNode;
  readonly range: number;
  readonly untilTick: number;
}

const timedReveals = defineWorldSingleton<{ reveals: TimedReveal[] }>(
  'TimedReveals',
  'fog',
  () => ({ reveals: [] }),
  { simOnly: true },
);

export const TimedReveals = timedReveals.component;

/** Start `reveal`, or carry a running one of the same seat, point and range on to the later end: a
 *  repeating rule keeps one reveal per area, not one per firing. */
export function addTimedReveal(world: World, reveal: TimedReveal): void {
  timedReveals.write(world, (state) => {
    const index = state.reveals.findIndex(
      (held) =>
        held.player === reveal.player &&
        held.range === reveal.range &&
        held.point.hx === reveal.point.hx &&
        held.point.hy === reveal.point.hy,
    );
    const held = state.reveals[index];
    if (held === undefined) state.reveals.push({ ...reveal, point: { ...reveal.point } });
    else state.reveals[index] = { ...held, untilTick: Math.max(held.untilTick, reveal.untilTick) };
  });
}

/** The reveals the lines started, in the order they ran; one that ran out stays until
 *  {@link dropLapsedReveals}. */
export function timedRevealsOf(world: World): readonly TimedReveal[] {
  return timedReveals.read(world).reveals;
}

/** Drop the reveals that ran out by `tick`; writes only when one did. */
export function dropLapsedReveals(world: World, tick: number): void {
  const reveals = timedReveals.read(world).reveals;
  if (!reveals.some((reveal) => reveal.untilTick <= tick)) return;
  timedReveals.write(world, (state) => {
    state.reveals = state.reveals.filter((reveal) => reveal.untilTick > tick);
  });
}
