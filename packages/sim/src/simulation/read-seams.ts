/**
 * Resolves the optional world resources a mapless sim lacks, then delegates to the owning system. The
 * public contract of each seam stays on its `Simulation` method.
 */
import type { ContentSet } from '@open-northland/data';
import { FOG_MODE, type FogMode, fogMode } from '../components/index.js';
import { lookById } from '../core/content-index/looks.js';
import { contentIndex } from '../core/content-index.js';
import type { World } from '../ecs/world.js';
import type { TerrainGraph } from '../nav/terrain/index.js';
import { type SeatPlacement, seatPlacementProbe } from '../systems/conflict/contested-ground.js';
import { lookPlacementProbe, type PlacementProbe } from '../systems/footprint/index.js';
import { houseBuildEnabled } from '../systems/progression/index.js';
import { type SignpostProbe, signpostProbe } from '../systems/signposts/index.js';
import { effectiveFogState, type FogState, maskFogState, viewedFogState } from '../systems/vision/index.js';

/** One viewer's fog: plain data and one pure accessor over the live {@link FogState} or a mask copy. */
export interface FogView {
  /** The seat whose perspective `stateAt` answers for, or {@link SHARED_SIGHT_VIEWER} for several
   *  seats' together; a render cache keys on it beside `generation`, since a spectator may switch
   *  seats under one unchanged mask. */
  readonly player: number;
  /** Never `OFF`, which yields a null view instead. */
  readonly mode: FogMode;
  readonly cellsWide: number;
  readonly cellsHigh: number;
  /** Bumps only when a mask byte or the mode changed, so render layers use it as a re-composite key. */
  readonly generation: number;
  /** The viewer's effective `FOG_STATE` at a cell, with a RECON map's known-terrain mapping applied. */
  readonly stateAt: (cellX: number, cellY: number) => number;
  /** The mask bytes {@link stateAt} reads, row-major one per cell, when the view holds a copy nothing
   *  writes to; absent over live state. Under one mode equal bytes read equal states, so a reader can
   *  diff two views' bytes and re-read only the cells that differ. */
  readonly cells?: Uint8Array;
}

/** A {@link SeatPlacement} with the seat's technology gate. */
export interface PlacementAsk extends Omit<SeatPlacement, 'paperLook'> {
  /** Whether a paper pays for the house, which moves the army rule from its surroundings to its plot. */
  readonly paper?: boolean | undefined;
  /** Off waives the technology gate of the look's nation, as a placing paper does. On by default. */
  readonly gated?: boolean | undefined;
}

const REFUSES_EVERY_NODE: PlacementProbe = { canPlace: () => false };

/** The placement rule for a house standing as `look`, as the `placeBuilding` command gates it; it refuses
 *  every node for a look the content has no row for. Null for a mapless sim. */
export function placementProbeFor(
  world: World,
  content: ContentSet,
  terrain: TerrainGraph | undefined,
  fog: FogState | undefined,
  look: number,
  ask: PlacementAsk = {},
): PlacementProbe | null {
  if (terrain === undefined) return null;
  const entry = lookById(contentIndex(content).looks, look);
  if (entry === undefined) return REFUSES_EVERY_NODE;
  const probe = seatPlacementProbe(world, content, fog, lookPlacementProbe(world, content, terrain, entry), {
    player: ask.player,
    withinReach: ask.withinReach,
    paperLook: ask.paper === true ? entry : undefined,
  });
  if (ask.gated === false) return probe;
  const enabled = houseBuildEnabled(world, { content }, ask.player, entry.nation, entry.typeId);
  return { canPlace: (x, y) => enabled && probe.canPlace(x, y) };
}

/** Null for a mapless sim. */
export function signpostProbeFor(
  world: World,
  content: ContentSet,
  terrain: TerrainGraph | undefined,
  player: number,
): SignpostProbe | null {
  if (terrain === undefined) return null;
  return signpostProbe(world, content, terrain, player);
}

/** Null when fog is OFF or the sim is mapless. */
export function fogViewFor(world: World, fog: FogState | undefined, player: number): FogView | null {
  if (fog === undefined) return null;
  const mode = fogMode(world);
  if (mode === FOG_MODE.OFF) return null;
  return {
    player,
    mode,
    cellsWide: fog.cellsWide,
    cellsHigh: fog.cellsHigh,
    generation: fog.generation,
    stateAt: (cellX: number, cellY: number) => effectiveFogState(fog, mode, player, cellX, cellY),
  };
}

/** One viewer's fog as plain data, for a reader on another thread: a copy of the viewer's vision-group
 *  mask, null while the group has none, or several seats' union, never null. {@link fogViewOfMask}
 *  reads it. */
export interface FogMaskAnswer {
  readonly player: number;
  readonly mode: FogMode;
  readonly cellsWide: number;
  readonly cellsHigh: number;
  readonly generation: number;
  readonly mask: Uint8Array | null;
}

/** Null when fog is OFF or the sim is mapless, as {@link fogViewFor}. */
export function fogMaskAnswerFor(
  world: World,
  fog: FogState | undefined,
  player: number,
): FogMaskAnswer | null {
  if (fog === undefined) return null;
  const mode = fogMode(world);
  if (mode === FOG_MODE.OFF) return null;
  return {
    player,
    mode,
    cellsWide: fog.cellsWide,
    cellsHigh: fog.cellsHigh,
    generation: fog.generation,
    mask: fog.tryMaskFor(player)?.slice() ?? null,
  };
}

/** The {@link FogView.player} of a view over several seats' sight together: no seat's own id. */
export const SHARED_SIGHT_VIEWER = -1;

/** The {@link FogView} over a mask answer: the same states `fogViewFor` answers at that generation. */
export function fogViewOfMask(answer: FogMaskAnswer): FogView {
  const { mode, cellsWide, cellsHigh } = answer;
  const mask = answer.mask ?? undefined;
  return {
    player: answer.player,
    mode,
    cellsWide,
    cellsHigh,
    generation: answer.generation,
    stateAt: (cellX: number, cellY: number) =>
      viewedFogState(maskFogState(mask, cellsWide, cellsHigh, cellX, cellY), mode),
    ...(mask !== undefined && mask.length === cellsWide * cellsHigh ? { cells: mask } : {}),
  };
}
