// The placement rules - what may be put down where. One store walk (./blockers.ts) enumerates every
// (cell, channel) a standing entity contributes, and ./blocker-journal.ts replays those stores into the
// incremental caches over them; ./building.ts consumes one count grid behind both the command gate and the
// overlay probe, and ./work-flag/ covers flags and signposts.

export { placementBlockerVersion } from './blockers.js';
export {
  canPlaceBuilding,
  canPlacePalisadeAnchor,
  lookPlacementProbe,
  type PlacementProbe,
  placementProbe,
} from './building.js';
export { SITE_REACH_RADIUS_NODES, type SiteReach, siteReachFor } from './site-reach.js';
export {
  findVehicleSite,
  isShipHouse,
  reusableVehicleSite,
  SHIP_SITE_RINGS,
  shipSiteWorkCells,
  VEHICLE_SITE_RINGS,
  type VehicleSiteVerdict,
  vehicleSiteRings,
  vehicleSiteWorkPoint,
} from './vehicle-site.js';
export {
  canPlaceWorkFlag,
  nearestWorkFlagPlacement,
  noteWorkFlagMove,
  onShoreOf,
  workFlagBlockerCounts,
  workFlagBlockerVersion,
  workFlagPlacementBlocks,
  workFlagPlacementTest,
} from './work-flag/index.js';
