import type { BuildingFootprint } from '@open-northland/data';
import type { BerthMark, PlacementGhost, PlacementOverlayFrame } from '@open-northland/render';
import {
  type BuildingPick,
  type CanPlaceAt,
  type GatePreview,
  probeOwner,
  type RoadPreview,
  techWaived,
} from '../../hud/tool-panel/placement.js';
import type { GhostPlotAt } from './ghost-plot.js';
import type { LinePreviewNode } from './line-tool.js';

export interface PlacementCursor {
  readonly overlay: PlacementOverlayFrame | null;
  readonly ghost: PlacementGhost | null;
}

export interface PlacementCursorInput {
  /** The look the tool panel holds, or null outside build mode; its art draws the ghost and the look
   *  picks its footprint and probe, its waiver ({@link techWaived}) the technology part of the live probe,
   *  and an admin pick's owner ({@link probeOwner}) whose ground rule it reads. */
  readonly building: BuildingPick | null;
  readonly palisadeGfxIndex?: number | null;
  /** The road tool is held. */
  readonly roadActive?: boolean;
  readonly signpostActive: boolean;
  /** The ship whose dock pick is armed, or null. */
  readonly dockVehicle: number | null;
  /** The shore points a dock click at a tile would moor its ships at (the armed dock pick's, or the
   *  selected ships' right-click), empty where it docks nothing. Absent, no berth shows. */
  readonly berthsAt?: (tile: { readonly col: number; readonly row: number }) => readonly BerthMark[];
  /** A pick that plants a work flag is armed: the flag follows the cursor until the click plants it or,
   *  for a flag trade's workplace pick, names a building. */
  readonly flagActive: boolean;
  /** Viewport-memoized band probes; each runs only when its own mode wins, so a frame never walks a
   *  band it would discard. */
  readonly buildingOverlay: (building: BuildingPick) => PlacementOverlayFrame | null;
  readonly signpostOverlay: () => PlacementOverlayFrame | null;
  readonly dockOverlay: (vehicle: number) => PlacementOverlayFrame | null;
  /** The tile under the cursor, or null off the map or off the canvas. */
  readonly tileAt: () => { readonly col: number; readonly row: number } | null;
  readonly canPlaceAt: CanPlaceAt;
  /** Whether the seat ever explored a node's ground; absent, it knows every node. */
  readonly exploredNode?: (col: number, row: number) => boolean;
  /** The ground the held building takes at a node, marked under its ghost, from the held look's footprint
   *  (`footprintOf`). Absent, no plot shows. */
  readonly plotAt?: GhostPlotAt;
  readonly footprintOf?: (look: number) => BuildingFootprint | undefined;
  /** How far a held look would shoot in defence mode from a node, undefined for a type without one. */
  readonly defenceRangeAt?: (look: number, col: number, row: number) => number | undefined;
  readonly blessingRangeFor?: (typeId: number) => number | undefined;
  /** The held workshop's ship-water verdict at the hovered node, as the placement gates read it: `false`
   *  warns of a shop that builds no ships there and tints the ghost, `undefined` while the answer is on
   *  its way, `null` for a type that takes no verdict. Absent, the ghost asks for no verdict. */
  readonly shipWaterAt?: (
    look: number,
    col: number,
    row: number,
    owner?: number,
  ) => boolean | null | undefined;
  readonly canPlaceSignpostAt: (col: number, row: number) => boolean;
  readonly palisadePreview?: (tile: {
    readonly col: number;
    readonly row: number;
  }) => readonly LinePreviewNode[] | null;
  /** The road line's plots, or the cancel line's, under the cursor. */
  readonly roadPreview?: (tile: { readonly col: number; readonly row: number }) => RoadPreview | null;
  /** The gate tool's gate under the cursor, which draws in place of span markers. */
  readonly gatePreview?: (tile: { readonly col: number; readonly row: number }) => GatePreview | null;
  /** A line has its first click, so the preview's first node marks where it starts. */
  readonly anchored?: boolean;
  /** The line tools' wash: a started line's reach or the gate tool's spans, null when it has none. */
  readonly palisadeWash?: () => PlacementOverlayFrame | null;
  /** Owner slot for signpost and work-flag ghosts - the renderer applies the session colour mapping. */
  readonly localPlayer: number;
}

/**
 * A held building's ghost stays over ground that rejects it, marked `refused` with its plot and nothing
 * else, unless the seat never explored that ground; a signpost's hides there. The original's house cursor vanishes over rejecting ground.
 * A held building takes precedence over a wall or road tool, those over a pending signpost, those over an armed
 * dock pick, whose wash of mooring spots stands the berth posts, and all of them over a pending work flag,
 * which has no wash: the sim snaps the flag to the nearest workable node on the click. With none of them,
 * selected ships still show where a right-click would moor them.
 */
export function placementCursor(input: PlacementCursorInput): PlacementCursor {
  const { building } = input;
  const palisadeGfxIndex = input.palisadeGfxIndex ?? null;
  if (input.roadActive === true) {
    // The wash stays while the pointer leaves the map; only the plots need a tile.
    const tile = input.tileAt();
    const plan = tile === null ? null : (input.roadPreview?.(tile) ?? null);
    return {
      overlay: input.palisadeWash?.() ?? null,
      ghost:
        plan === null
          ? null
          : {
              kind: 'line',
              nodes: plan.nodes,
              anchored: plan.anchored,
              marker: plan.cancel ? 'roadCancel' : 'road',
            },
    };
  }
  if (building === null && palisadeGfxIndex === null && !input.signpostActive) {
    if (input.dockVehicle !== null)
      return { overlay: input.dockOverlay(input.dockVehicle), ghost: berthGhost(input) };
    if (!input.flagActive) return { overlay: null, ghost: berthGhost(input) };
    const tile = input.tileAt();
    return {
      overlay: null,
      ghost: tile === null ? null : { kind: 'flag', col: tile.col, row: tile.row, player: input.localPlayer },
    };
  }
  const signpostFrame = building === null && palisadeGfxIndex === null ? input.signpostOverlay() : null;
  const overlay = building === null ? signpostFrame : input.buildingOverlay(building);
  if (building === null && palisadeGfxIndex === null && signpostFrame === null)
    return { overlay, ghost: null };

  const tile = input.tileAt();
  if (palisadeGfxIndex !== null) {
    // The wash stays while the pointer leaves the map; only the markers need a tile.
    const overlay = input.palisadeWash?.() ?? null;
    const gate = tile === null ? null : (input.gatePreview?.(tile) ?? null);
    if (gate !== null) return { overlay, ghost: { kind: 'gate', ...gate } };
    const nodes = tile === null ? null : (input.palisadePreview?.(tile) ?? null);
    return {
      overlay,
      ghost: nodes === null ? null : { kind: 'line', nodes, anchored: input.anchored === true },
    };
  }
  if (tile === null) return { overlay, ghost: null };
  if (building !== null) {
    const { look, typeId, art } = building;
    const plot = input.plotAt?.(input.footprintOf?.(look), tile.col, tile.row);
    const held = {
      kind: 'building',
      col: tile.col,
      row: tile.row,
      buildingType: typeId,
      tribe: art.tribe,
      ...(art.record === undefined ? {} : { record: art.record }),
      ...(plot === undefined ? {} : { plot }),
    } as const;
    const waived = techWaived(building);
    if (!input.canPlaceAt(look, tile.col, tile.row, waived, probeOwner(building))) {
      // A refused ghost rides the terrain, so over ground the seat never explored it would trace the
      // hills.
      return {
        overlay,
        ghost: input.exploredNode?.(tile.col, tile.row) === false ? null : { ...held, refused: true },
      };
    }
    const defenceRangeNodes = input.defenceRangeAt?.(look, tile.col, tile.row);
    const blessingRangeNodes = input.blessingRangeFor?.(typeId);
    // The verdict rides the ghost that shows it: `false` tints the body and raises the chip beside it.
    const shipWater = input.shipWaterAt?.(look, tile.col, tile.row, probeOwner(building));
    const ghost: PlacementGhost = {
      ...held,
      ...(defenceRangeNodes === undefined ? {} : { defenceRangeNodes }),
      ...(blessingRangeNodes === undefined ? {} : { blessingRangeNodes }),
      ...(shipWater === false ? { warn: true } : {}),
    };
    return { overlay, ghost };
  }
  return input.canPlaceSignpostAt(tile.col, tile.row)
    ? { overlay, ghost: { kind: 'signpost', col: tile.col, row: tile.row, player: input.localPlayer } }
    : { overlay, ghost: null };
}

function berthGhost(input: PlacementCursorInput): PlacementGhost | null {
  const tile = input.berthsAt === undefined ? null : input.tileAt();
  const berths = tile === null ? [] : (input.berthsAt?.(tile) ?? []);
  return berths.length === 0 ? null : { kind: 'berths', berths };
}
