// The building/resource ground-footprint package - the collision/placement model extracted from the
// original's `[GfxHouse]` records (`blocked` walk-block body, `familyBody` max-level body, `reserved`
// build-exclusion zone, `door` entry cell) and the `[GfxLandscape]` resource areas. A leaf: it imports no
// tick system, only the shared system context and the `spatial/` leaves.
//
// A completed building TYPE without a footprint (synthetic test content; the one real graphics-less type)
// keeps the pre-footprint behavior: it places without collision checks, blocks no cell, and is interacted
// with on its anchor tile. While under construction, every type instead uses its legal work perimeter.

export {
  buildingWalkBodyOf,
  type ConstructionPlot,
  constructionSitePlots,
  dynamicBlockOverlay,
  walkBlockedBodyOf,
} from './blocked.js';
export { buildingBlockedCells, buildingDoorwayNodes } from './building-blocked-cache.js';
export { collectStandOf } from './collect-stand.js';
export {
  anchoredStanceCells,
  atInteractionNode,
  constructionWorkCell,
  constructionWorkCells,
  type InteractionNode,
  interactionNode,
  positionedInteractionCell,
  positionedStanceCells,
  resourceStanceCells,
  resourceWorkCell,
  stanceOverlayEpoch,
} from './interaction.js';
export {
  canPlaceBuilding,
  canPlaceWorkFlag,
  findVehicleSite,
  isShipHouse,
  lookPlacementProbe,
  nearestWorkFlagPlacement,
  noteWorkFlagMove,
  onShoreOf,
  type PlacementProbe,
  placementBlockerVersion,
  placementProbe,
  reusableVehicleSite,
  SHIP_SITE_RINGS,
  SITE_REACH_RADIUS_NODES,
  type SiteReach,
  shipSiteWorkCells,
  siteReachFor,
  VEHICLE_SITE_RINGS,
  type VehicleSiteVerdict,
  vehicleSiteRings,
  vehicleSiteWorkPoint,
  workFlagBlockerCounts,
  workFlagBlockerVersion,
  workFlagPlacementBlocks,
  workFlagPlacementTest,
} from './placement/index.js';
export { resourceBlockedCells } from './resource-blocked-cache.js';
export {
  contentFootprintCells,
  footprintCellsOf,
  tryFootprintCellsOf,
} from './resource-footprint-cells.js';
export {
  anchorOnlyFootprint,
  createResourceNode,
  type ResourceNodeSpec,
  resourceFootprintForGood,
  stampResourceFootprint,
  stampResourceFootprintData,
  stampResourceFootprintOrFallback,
  unstampResourceFootprint,
} from './resources.js';
export { ROUTE_REGION_POCKET_CAP, routeRegions } from './route-regions.js';
export { vehicleBlockedCells } from './vehicle-blocked-cache.js';
export {
  discOffsets,
  forEachVehicleFootprintNode,
  hexDisc,
  type VehicleDisc,
  vehicleAnchor,
  vehicleDisc,
  vehicleDoorNode,
  vehicleDoorPoint,
  vehicleFootprintNodes,
  vehicleStandNode,
} from './vehicle-footprint.js';
