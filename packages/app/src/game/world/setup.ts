import type { Simulation } from '@open-northland/sim';

/** The seam a world builder hands its assembly steps: commands that land before the first tick. */
export type WorldSetup = Pick<Simulation, 'enqueueSetup'>;

/** A built world: the sim, and plain data the runtime reads once. */
export interface BuiltWorld<E> {
  readonly sim: Simulation;
  readonly extras: E;
}
