import { type FootprintCell, lastByTypeId } from '@open-northland/data';
import { type BuildingTypeBinding, type HouseBodyOf, houseRecordKey } from '@open-northland/render';
import type { SignpostReachView } from '@open-northland/sim';
import { systems } from '@open-northland/sim';
import { buildingSignAnchorsFor } from '../../content/building-gfx/index.js';
import { loadIr } from '../../content/ir/load.js';
import type { ContentIr } from '../../content/ir/rows.js';
import { workerRoleOf } from '../../game/sandbox/index.js';
import {
  buildingTypeOf,
  type HouseLooks,
  houseArtOf,
  houseFootprintIn,
  houseOf,
} from '../../game/snapshot/index.js';
import type { ViewerSeat } from '../../game/viewer-seat.js';
import type { WorldTribes } from '../../game/world-tribes.js';
import { goodName } from '../../i18n/index.js';
import type { SessionHost } from '../../session/index.js';
import type { PlacementProbeViews } from '../placement/gates.js';
import {
  makeDockOverlaySource,
  makeLitOverlaySource,
  makeOverlayFrameSource,
  makeSignpostOverlaySource,
} from '../placement/overlay.js';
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
  readonly authoredBuildings?: BuildingTypeBinding['byEntity'];
  /** The house records a building may stand as, whose own flag points its signs take. */
  readonly recordBuildings?: BuildingTypeBinding['byRecord'];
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
  /** The civilizations this world fields: the tribes whose building anchors are indexed. */
  readonly tribes: WorldTribes;
  /** Owner slot → team-colour slot for the life hearts; absent = identity. */
  readonly playerColourOf?: ((player: number) => number) | undefined;
  /** The selection the life-heart projection reads; absent = nothing selected. */
  readonly selection?: HeartSelection | undefined;
}

/** The building read models by type and house: the footprint the house stands on, plus the per-skin
 *  sign-post and garrison-mast anchors. */
export function buildingModels(
  buildings: SessionHost['content']['buildings'],
  looks: HouseLooks,
  ir: ContentIr | null,
  tribes: WorldTribes,
  authored?: BuildingTypeBinding['byEntity'],
  byRecord?: BuildingTypeBinding['byRecord'],
): { readonly geometryOf: GeometryBuildingInfoOf; readonly infoOf: BuildingDoorInfoOf } {
  const byType = lastByTypeId(buildings);
  const anchorsOf = buildingSignAnchorsFor(ir, tribes);
  // Memoized per type and house: the door-badge and sign projections ask for every building on every new
  // snapshot, and the answer only changes when the content does.
  const geometryCache = new Map<string, GeometryBuildingInfo | undefined>();
  const geometryOf: GeometryBuildingInfoOf = (typeId, house) => {
    if (typeId === undefined || house === undefined) return undefined;
    const key = `${typeId}:${systems.houseIdentityKey(house)}`;
    const held = geometryCache.get(key);
    if (held !== undefined || geometryCache.has(key)) return held;
    const b = byType.get(typeId);
    const geometry = b === undefined ? undefined : { id: b.id, footprint: houseFootprintIn(looks, house) };
    geometryCache.set(key, geometry);
    return geometry;
  };
  const cache = new Map<string, BuildingDoorInfo | undefined>();
  const canonicalInfoOf: BuildingDoorInfoOf = (typeId, house) => {
    if (typeId === undefined || house === undefined) return undefined;
    const key = `${typeId}:${systems.houseIdentityKey(house)}`;
    const held = cache.get(key);
    if (held !== undefined || cache.has(key)) return held;
    const type = byType.get(typeId);
    const geometry = geometryOf(typeId, house);
    const art = houseArtOf(looks, house);
    // A house record the building stands as carries its own flag point, as an authored one does.
    const own =
      art?.record === undefined ? undefined : byRecord?.get(houseRecordKey(art.tribe, typeId, art.record));
    const info =
      type === undefined || geometry === undefined || art === undefined
        ? undefined
        : {
            ...geometry,
            ...anchorsOf(typeId, art.tribe),
            ...(own === undefined ? {} : { flagPoint: own.flagPoint }),
            entered: takesSettlersIn(type),
          };
    cache.set(key, info);
    return info;
  };
  const authoredInfo = new Map<number, BuildingDoorInfo | undefined>();
  const infoOf: BuildingDoorInfoOf = (typeId, house, entity) => {
    const row = entity === undefined ? undefined : authored?.get(entity);
    if (
      entity === undefined ||
      row === undefined ||
      house === undefined ||
      row.typeId !== typeId ||
      row.tribe !== houseArtOf(looks, house)?.tribe
    ) {
      return canonicalInfoOf(typeId, house);
    }
    if (!authoredInfo.has(entity)) {
      const info = canonicalInfoOf(typeId, house);
      authoredInfo.set(entity, info === undefined ? undefined : { ...info, flagPoint: row.flagPoint });
    }
    return authoredInfo.get(entity);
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
  /** Per-type, per-tribe geometry for the debug overlay; the anchors travel with the projections. */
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
    ir,
    deps.tribes,
    deps.authoredBuildings,
    deps.recordBuildings,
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
      workerRoleOf,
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
    ),
  };
}
