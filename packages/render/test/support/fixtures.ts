import {
  FOG_MODE,
  FOG_STATE,
  type FogMode,
  type FogView,
  fogSettings,
  type WorldSnapshot,
} from '@open-northland/sim';
import type { FogGhost, GhostSource } from '../../src/data/fog/index.js';
import { ONE } from '../../src/data/projection/index.js';
import type { SpriteState } from '../../src/data/scene/index.js';
import {
  type BuildingBobRef,
  type BuildingLookBinding,
  type LookArt,
  lookupFrame,
  resolveSpriteBobId,
} from '../../src/data/sprites/index.js';
import type { DrawnGeometry } from '../../src/gpu/sprite-pool/index.js';
import type { AtlasFrame, DrawItem, SceneTerrain, SpriteAtlas, SpriteBindings } from '../../src/index.js';

/**
 * Shared snapshot fixtures for the render tests. A `WorldSnapshot` is plain data with no class
 * instances or live Maps, so the tests hand-build one instead of spinning up a Simulation.
 */

/** One look's art for {@link lookBinding}: `body` is shorthand for a single stage of one skin, and an
 *  absent `level` puts the first stage at level 0. */
export type LookFixture = Partial<LookArt> & { readonly body?: BuildingBobRef };

/** A {@link BuildingLookBinding} holding the art of the listed looks, every other look drawing `default`. */
export function lookBinding(
  looks: Readonly<Record<number, LookFixture>>,
  rest: Omit<BuildingLookBinding, 'byLook'>,
): BuildingLookBinding {
  const byLook: (LookArt | undefined)[] = [];
  for (const [look, { body, ...art }] of Object.entries(looks)) {
    byLook[Number(look)] = { level: 0, stages: body === undefined ? [] : [{ bodies: [body] }], ...art };
  }
  return { byLook, ...rest };
}

/** A {@link DrawItem} of the given kind at the origin (`ref 1`, depth 0), plus any extra fields a
 *  resolver test reads. */
export function drawItem(kind: DrawItem['kind'], fields: Partial<DrawItem> = {}): DrawItem {
  return { kind, ref: 1, x: 0, y: 0, depth: 0, ...fields };
}

/** The atlas rect a draw item selects from one atlas, or `null` for a terrain tile, an unbound kind or a
 *  bob id the atlas has no frame for. */
export function resolveSpriteFrame(
  item: DrawItem,
  bindings: SpriteBindings,
  atlas: SpriteAtlas,
  tick = 0,
): AtlasFrame | null {
  const bobId = resolveSpriteBobId(item, bindings, tick);
  return bobId === null ? null : lookupFrame(atlas, bobId);
}

/** Each field takes `| undefined` so a caller can forward its own optional argument through;
 *  `exactOptionalPropertyTypes` rejects an explicit `undefined` against a bare `?:`. An absent or
 *  `undefined` field is left off the item, because the resolvers distinguish absent from falsy. */
export interface SettlerItemFields {
  readonly facing?: number | undefined;
  readonly atomicId?: number | undefined;
  readonly elapsed?: number | undefined;
  readonly carrying?: boolean | undefined;
  readonly carryGood?: number | undefined;
  readonly engaged?: boolean | undefined;
}

/** A settler {@link DrawItem}; omitting `state` gives the stateless back-compat item. */
export function settlerItem(state?: SpriteState, fields: SettlerItemFields = {}): DrawItem {
  return drawItem('settler', {
    ...(state !== undefined ? { state } : {}),
    ...(fields.facing !== undefined ? { facing: fields.facing } : {}),
    ...(fields.atomicId !== undefined ? { atomicId: fields.atomicId } : {}),
    ...(fields.elapsed !== undefined ? { elapsed: fields.elapsed } : {}),
    ...(fields.carrying ? { carrying: true } : {}),
    ...(fields.carryGood !== undefined ? { carryGood: fields.carryGood } : {}),
    ...(fields.engaged ? { engaged: true } : {}),
  });
}

/** The smallest flat grid with both row parities, so a spec can place an entity on an odd
 *  (half-shifted) row. */
export const FLAT_3x2: SceneTerrain = { width: 3, height: 2, typeIds: [1, 1, 2, 2, 1, 1] };

/** A snapshot entity at a fractional tile position; Fixed is a scaled integer, so fractions are exact. */
export function entity(
  id: number,
  tileX: number,
  tileY: number,
  marker: Record<string, unknown>,
): { id: number; components: Readonly<Record<string, unknown>> } {
  return { id, components: { Position: { x: tileX * ONE, y: tileY * ONE }, ...marker } };
}

/** Ticks a {@link shotAt} fixture flies its chord over, fine enough for any fraction a spec places it at. */
const SHOT_FIXTURE_FLIGHT_TICKS = 1000;

/**
 * A shot in flight drawn at `(tileX, tileY)` in a snapshot of tick 1, {@link snapshotOf}'s default. A shot
 * has no Position: it stands on its chord from `Projectile.originX/Y` to `aimX/Y` by its launch and land
 * ticks, which this sets to put it at the point. The point lies on the chord; a missing origin or aim is
 * the point itself.
 */
export function shotAt(
  id: number,
  tileX: number,
  tileY: number,
  projectile: Record<string, unknown> = {},
): { id: number; components: Readonly<Record<string, unknown>> } {
  const tile = (field: unknown, fallback: number) => (typeof field === 'number' ? field / ONE : fallback);
  const ox = tile(projectile.originX, tileX);
  const oy = tile(projectile.originY, tileY);
  const ax = tile(projectile.aimX, tileX);
  const ay = tile(projectile.aimY, tileY);
  const chord = Math.hypot(ax - ox, ay - oy);
  const flown = chord === 0 ? 0 : Math.hypot(tileX - ox, tileY - oy) / chord;
  const launchTick = 1 - Math.round(flown * SHOT_FIXTURE_FLIGHT_TICKS);
  return {
    id,
    components: {
      Projectile: {
        ...projectile,
        originX: ox * ONE,
        originY: oy * ONE,
        aimX: ax * ONE,
        aimY: ay * ONE,
        launchTick,
        landTick: launchTick + SHOT_FIXTURE_FLIGHT_TICKS + 1,
      },
    },
  };
}

/** Canonicalized to the ascending-id order `takeSnapshot` guarantees, so a fixture cannot hand a reader
 *  a shape the sim never produces. */
export function snapshotOf(entities: WorldSnapshot['entities'], tick = 1): WorldSnapshot {
  return { tick, entities: [...entities].sort((a, b) => a.id - b.id), events: [] };
}

/** A {@link DrawnGeometry} whose seams report nothing drawn, except the ones a test overrides. */
export function drawnGeometry(seams: Partial<DrawnGeometry> = {}): DrawnGeometry {
  return { boundsOf: () => undefined, anchorOf: () => undefined, ...seams };
}

/** A {@link FogView} over a sparse `"cx,cy"` map where a missing cell is UNEXPLORED, mirroring the sim's
 *  known-terrain rule so a RECON spec reads the same mapping the app does. */
export function fogViewOf(
  states: ReadonlyMap<string, number>,
  generation: number,
  mode: FogMode = FOG_MODE.CLASSIC,
): FogView {
  return {
    player: 0,
    mode,
    cellsWide: 64,
    cellsHigh: 64,
    generation,
    stateAt: (cx, cy) => {
      const raw = states.get(`${cx},${cy}`) ?? FOG_STATE.UNEXPLORED;
      if (raw === FOG_STATE.UNEXPLORED && fogSettings(mode)?.terrainKnown === true) return FOG_STATE.EXPLORED;
      return raw;
    },
  };
}

/** A {@link GhostSource} over a fixed list of drawable ghosts; every query answers with the whole list,
 *  the widest superset the contract allows. */
export function ghostSourceOf(ghosts: readonly FogGhost[]): GhostSource {
  return {
    version: 0,
    within: (_box, out) => {
      out.push(...ghosts);
      return out;
    },
    has: (ref) => ghosts.some((ghost) => ghost.ref === ref),
  };
}

/** Every ghost a store draws, ascending by ref. */
export function drawableGhosts(source: GhostSource): FogGhost[] {
  return source.within(undefined, []).sort((a, b) => a.ref - b.ref);
}
