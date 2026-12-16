import {
  type LookSignAnchors,
  lookSignAnchors,
  lookSources,
} from '@open-northland/content/building-gfx/index';
import { loadIr } from '@open-northland/content/ir/load';
import { type FootprintCell, lastByTypeId } from '@open-northland/data';
import { goodName } from '@open-northland/i18n';
import type { HouseBodyOf } from '@open-northland/render';
import type { SignpostReachView } from '@open-northland/sim';
import { systems } from '@open-northland/sim';
import { workerRoleOf } from '@open-northland/world/game/sandbox/index';
import {
  buildingTypeOf,
  type HouseLooks,
  houseFootprintIn,
  houseOf,
  personJobResolver,
  playedJobType,
} from '@open-northland/world/game/snapshot/index';
import type { ViewerSeat } from '@open-northland/world/game/viewer-seat';
import type { SessionHost } from '@open-northland/world/session/index';
import {
  makeDockOverlaySource,
  makeLitOverlaySource,
  makeOverlayFrameSource,
  makeSignpostOverlaySource,
  type PlacementProbeViews,
} from '@open-northland/world-view/placement/overlay';
import {
  type BuildingDoorInfo,
  type BuildingDoorInfoOf,
  createSnapshotProjections,
  experienceStarRules,
  type FogGates,
  type GeometryBuildingInfo,
  type GeometryBuildingInfoOf,
  type HeartSelection,
  takesSettlersIn,
} from '../projections/index.js';

export interface ViewReadModelDeps {
  readonly signpostReach?: (player: number) => SignpostReachView | null;
  readonly inventoryVersion?: () => number;
  /** The placement answers the overlays walk, shared with the click gates. */
  readonly probes: PlacementProbeViews;
  readonly host: SessionHost;
  readonly mapSize: { readonly width: number; readonly height: number };
  /** The seat that places and probes; the HUD figures follow `viewer` instead. */
  readonly localPlayer: number;
  readonly viewer: ViewerSeat;
  readonly fogGates: FogGates;
  /** Owner slot → team-colour slot for the life hearts; absent = identity. */
  readonly playerColourOf?: ((player: number) => number) | undefined;
  /** The selection the life-heart projection reads; absent = nothing selected. */
  readonly selection?: HeartSelection | undefined;
}

/** The building read models by type, house and level: the footprint the house stands on, plus the
 *  sign-post and garrison-mast anchors its look's record authors at that stage. */
export function buildingModels(
  buildings: SessionHost['content']['buildings'],
  looks: HouseLooks,
  anchorsOf: LookSignAnchors,
): { readonly geometryOf: GeometryBuildingInfoOf; readonly infoOf: BuildingDoorInfoOf } {
  const byType = lastByTypeId(buildings);
  // Memoized per type, look and level: the door-badge and sign projections ask for every building on every new
  // snapshot, and the answer only changes when the content does.
  const geometryCache = new Map<string, GeometryBuildingInfo | undefined>();
  const geometryOf: GeometryBuildingInfoOf = (typeId, house) => {
    if (typeId === undefined || house === undefined) return undefined;
    const key = `${typeId}:${house.look}`;
    const held = geometryCache.get(key);
    if (held !== undefined || geometryCache.has(key)) return held;
    const b = byType.get(typeId);
    const geometry = b === undefined ? undefined : { id: b.id, footprint: houseFootprintIn(looks, house) };
    geometryCache.set(key, geometry);
    return geometry;
  };
  const cache = new Map<string, BuildingDoorInfo | undefined>();
  const infoOf: BuildingDoorInfoOf = (typeId, house, level) => {
    if (typeId === undefined || house === undefined) return undefined;
    const key = `${typeId}:${house.look}:${level}`;
    const held = cache.get(key);
    if (held !== undefined || cache.has(key)) return held;
    const type = byType.get(typeId);
    const geometry = geometryOf(typeId, house);
    const info =
      type === undefined || geometry === undefined || looks[house.look] === undefined
        ? undefined
        : { ...geometry, ...anchorsOf(house.look, level), entered: takesSettlersIn(type) };
    cache.set(key, info);
    return info;
  };
  return { geometryOf, infoOf };
}

/** {@link HouseBodyOf} over `geometryOf`, held per snapshot entity object so a frame that asks again of
 *  an unchanged house builds no lookup key. */
function houseBodies(geometryOf: GeometryBuildingInfoOf): HouseBodyOf {
  const held = new WeakMap<object, readonly FootprintCell[] | undefined>();
  return (house) => {
    if (held.has(house)) return held.get(house);
    const body = geometryOf(buildingTypeOf(house), houseOf(house))?.footprint?.blocked;
    held.set(house, body);
    return body;
  };
}

export interface ViewReadModels extends ReturnType<typeof createSnapshotProjections> {
  /** A good's display name by sim goodType, falling back to its id. */
  readonly goodLabel: (typeId: number) => string | undefined;
  /** Per-type, per-look geometry for the debug overlay; the anchors travel with the projections. */
  readonly buildingGeometry: GeometryBuildingInfoOf;
  /** The body cells a placed house stands on, which the temple aura spreads from. */
  readonly houseBodyOf: HouseBodyOf;
  /** The memoized build-mode band probe and its erect-signpost twin. */
  readonly overlayFrame: ReturnType<typeof makeOverlayFrameSource>;
  readonly signpostOverlayFrame: ReturnType<typeof makeSignpostOverlaySource>;
  /** The wash that lights a started line's reach or another tool's node set. */
  readonly litOverlayFrame: ReturnType<typeof makeLitOverlaySource>;
  readonly dockOverlayFrame: ReturnType<typeof makeDockOverlaySource>;
}

export async function createViewReadModels(deps: ViewReadModelDeps): Promise<ViewReadModels> {
  const { host, mapSize, localPlayer, fogGates } = deps;
  const goodLabelByType = new Map(host.content.goods.map((g) => [g.typeId, goodName(g)]));
  const ir = await loadIr();
  const buildings = buildingModels(
    host.content.buildings,
    host.content.buildingLooks,
    lookSignAnchors(ir, lookSources(host.content, ir)),
  );
  return {
    goodLabel: (typeId) => goodLabelByType.get(typeId),
    buildingGeometry: buildings.geometryOf,
    houseBodyOf: houseBodies(buildings.geometryOf),
    overlayFrame: makeOverlayFrameSource(deps.probes, host, mapSize, localPlayer),
    signpostOverlayFrame: makeSignpostOverlaySource(deps.probes, host, mapSize, localPlayer),
    litOverlayFrame: makeLitOverlaySource(deps.probes, host, mapSize, localPlayer),
    dockOverlayFrame: makeDockOverlaySource(deps.probes, host, mapSize, localPlayer),
    ...createSnapshotProjections(
      deps.viewer,
      buildings.infoOf,
      (member) => {
        const job = playedJobType(host.content, member);
        return job === undefined ? undefined : workerRoleOf(job);
      },
      fogGates,
      mapSize,
      {
        // The same content read the sim's capture drive keys on.
        isLivestockTribe: (tribe) => systems.isCatchableAnimal(host.content, tribe),
        playerColourOf: deps.playerColourOf,
        selection: deps.selection,
        starRules: experienceStarRules(host.content),
      },
      deps.signpostReach,
      deps.inventoryVersion,
      personJobResolver(host.content),
    ),
  };
}
