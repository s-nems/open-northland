import { clamp01, lerp } from '../../math.js';
import { type PositionValue, readNumFieldOrNull } from '../../snapshot/index.js';

/** The point a shot was loosed from (`Projectile.originX/originY`, fixed-point), or `null` when
 *  unreadable. */
export function readProjectileOrigin(components: Readonly<Record<string, unknown>>): PositionValue | null {
  const p = components.Projectile as { originX?: unknown; originY?: unknown } | undefined;
  if (p === undefined || typeof p.originX !== 'number' || typeof p.originY !== 'number') return null;
  return { x: p.originX, y: p.originY };
}

/** The release-time target point (`Projectile.aimX/aimY`, fixed-point), or `null` when unreadable. */
export function readProjectileAim(components: Readonly<Record<string, unknown>>): PositionValue | null {
  const p = components.Projectile as { aimX?: unknown; aimY?: unknown } | undefined;
  if (p === undefined || typeof p.aimX !== 'number' || typeof p.aimY !== 'number') return null;
  return { x: p.aimX, y: p.aimY };
}

/** The building a garrison shot was loosed from (`Projectile.cover`), or `null` for a shot from open
 *  ground - the scene leaves the shot from that building's firing post. */
export function readProjectileCover(components: Readonly<Record<string, unknown>>): number | null {
  return readNumFieldOrNull(components, 'Projectile', 'cover');
}

/** The `munitionType` a shot's sprite binds by, or `null` when unreadable. */
export function readProjectileMunition(components: Readonly<Record<string, unknown>>): number | null {
  return readNumFieldOrNull(components, 'Projectile', 'munitionType');
}

/** Whether the shot is a siege shot, one that bursts on the ground where it lands (`Projectile.impact`). */
export function readProjectileSiege(components: Readonly<Record<string, unknown>>): boolean {
  const p = components.Projectile as { impact?: unknown } | undefined;
  return p?.impact !== undefined && p.impact !== null;
}

/** The ticks a shot draws along its chord: it rests on the aim from the tick before it lands. */
export function shotFlightTicks(launchTick: number, landTick: number): number {
  return Math.max(1, landTick - launchTick - 1);
}

/**
 * Where a shot stands at snapshot `tick`, fixed-point like a `Position`: on its chord from the release
 * point to the aim, resting at the release point through its launch tick and reaching the aim the tick
 * before it lands. The sim keeps no place for a shot in flight; this is the one it is drawn at. Null when
 * unreadable.
 */
export function readProjectilePositionAt(
  components: Readonly<Record<string, unknown>>,
  tick: number,
): PositionValue | null {
  const p = components.Projectile as Readonly<Record<string, unknown>> | undefined;
  if (p === undefined) return null;
  const { originX, originY, aimX, aimY, launchTick, landTick } = p;
  if (
    typeof originX !== 'number' ||
    typeof originY !== 'number' ||
    typeof aimX !== 'number' ||
    typeof aimY !== 'number' ||
    typeof launchTick !== 'number' ||
    typeof landTick !== 'number'
  ) {
    return null;
  }
  const flown = clamp01((tick - launchTick) / shotFlightTicks(launchTick, landTick));
  return { x: lerp(originX, aimX, flown), y: lerp(originY, aimY, flown) };
}
