/**
 * The defensive component-access primitives every snapshot reader builds on. Each is total: a missing
 * or malformed component reads as its absent value (`null`/`undefined`), never a throw, because the
 * scene must survive any snapshot shape.
 */

import { positionAt } from '@open-northland/sim';

/**
 * A snapshot position as plain data (Fixed = a scaled integer), redeclared here so `render` does not
 * reach into sim internals for a 2-field shape.
 */
export interface PositionValue {
  readonly x: number;
  readonly y: number;
}

/** Where the entity stands at `tick`, the snapshot's tick: a walker's derived along the leg its
 *  `Position` announces. What draws, picks or follows an entity reads this. */
export function readPosition(
  components: Readonly<Record<string, unknown>>,
  tick: number,
): PositionValue | null {
  return positionAt(components.Position, tick);
}

/** The snapshot's `Position` as carried: a standing entity's position, a walker's at the start of the leg
 *  it walks. For things that never walk, and for a reader that places every carrier on the map by node,
 *  which would otherwise derive every walker each tick. */
export function readPlacedPosition(components: Readonly<Record<string, unknown>>): PositionValue | null {
  const p = components.Position as Partial<PositionValue> | undefined;
  if (p === undefined || typeof p.x !== 'number' || typeof p.y !== 'number') return null;
  return p as PositionValue;
}

/** Read one numeric field off a possibly absent or malformed component - `undefined` when the component
 *  is missing or the field is not a number. */
export function readNumField(
  components: Readonly<Record<string, unknown>>,
  component: string,
  field: string,
): number | undefined {
  const c = components[component] as Record<string, unknown> | undefined;
  const v = c?.[field];
  return typeof v === 'number' ? v : undefined;
}

/** {@link readNumField} for the readers whose absent value is `null`. */
export function readNumFieldOrNull(
  components: Readonly<Record<string, unknown>>,
  component: string,
  field: string,
): number | null {
  return readNumField(components, component, field) ?? null;
}
