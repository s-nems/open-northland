import { teamColourVersion } from '@open-northland/client-shell/accessibility/team-colour';
import {
  buildHud,
  emptyHud,
  fogTileVisible,
  type HudModel,
  ONE,
  type PersonJobOf,
  type PlacementOverlayCell,
} from '@open-northland/render';
import { anchorTileBox, type Viewport } from '@open-northland/render/data';
import type { SignpostReachView } from '@open-northland/sim';
import { TILE_BUCKET_SIZE, type TileBox, type WorldSnapshot } from '@open-northland/sim';
import { pickableSeat, type ViewerSeat } from '@open-northland/world/game/viewer-seat';
import { computeConstructionSigns } from './construction-signs.js';
import {
  type BuildingDoorInfoOf,
  computeDoorBadges,
  type DoorBadgeCache,
  type StaffRoleOf,
} from './door-badges.js';
import { computeExperienceStars, type ExperienceStarInputs } from './experience-stars.js';
import type { FogGates } from './fog-gates.js';
import { computeLifeHearts, type LifeHeartInputs } from './life-hearts.js';
import { computeOpenDoors } from './open-doors.js';
import { computeRoadEntrances } from './road-entrances.js';
import { computeSettlerBubbles } from './settler-bubbles.js';

/**
 * Memoize a projection per snapshot instance, so an O(entities) read runs once per tick and not once
 * per frame. `versionOf` additionally keys the memo on caller state outside the snapshot. Keyed weakly,
 * so a consumer that stops pulling releases the snapshot it last read.
 */
export function memoBySnapshot<T>(
  build: (snapshot: WorldSnapshot) => T,
  versionOf?: () => number,
): (snapshot: WorldSnapshot) => T {
  const memo = new WeakMap<WorldSnapshot, { version: number; value: T }>();
  return (snapshot) => {
    const version = versionOf?.() ?? 0;
    const hit = memo.get(snapshot);
    if (hit !== undefined && hit.version === version) return hit.value;
    const value = build(snapshot);
    memo.set(snapshot, { version, value });
    return value;
  };
}

/** The candidate box of a mark over the sprites' cull `viewport`: every tile whose anchor can land in it,
 *  grown to whole position-index buckets so a scroll inside them keeps the memo. */
function markTileBox(viewport: Viewport): TileBox {
  const box = anchorTileBox(viewport);
  return {
    minX: Math.floor(box.minX / TILE_BUCKET_SIZE) * TILE_BUCKET_SIZE,
    minY: Math.floor(box.minY / TILE_BUCKET_SIZE) * TILE_BUCKET_SIZE,
    maxX: Math.ceil(box.maxX / TILE_BUCKET_SIZE) * TILE_BUCKET_SIZE,
    maxY: Math.ceil(box.maxY / TILE_BUCKET_SIZE) * TILE_BUCKET_SIZE,
  };
}

function sameBox(a: TileBox | undefined, b: TileBox | undefined): boolean {
  if (a === undefined || b === undefined) return a === b;
  return a.minX === b.minX && a.minY === b.minY && a.maxX === b.maxX && a.maxY === b.maxY;
}

/** A mark projection memoized per snapshot and screen box, see {@link memoByScreen}. */
interface ScreenMemo<T> {
  (snapshot: WorldSnapshot, viewport?: Viewport): T;
  /** What the last read of `snapshot` answered, under whatever box, or the whole map's when none did. */
  readonly latest: (snapshot: WorldSnapshot) => T;
}

/** {@link memoBySnapshot} for a mark projection that reads only the units under the screen: keyed on the
 *  candidate box too, and no viewport reads the whole map. */
function memoByScreen<T>(
  build: (snapshot: WorldSnapshot, box: TileBox | undefined) => T,
  versionOf: () => number,
): ScreenMemo<T> {
  const memo = new WeakMap<WorldSnapshot, { version: number; box: TileBox | undefined; value: T }>();
  const read = (snapshot: WorldSnapshot, viewport?: Viewport): T => {
    const version = versionOf();
    const box = viewport === undefined ? undefined : markTileBox(viewport);
    const hit = memo.get(snapshot);
    if (hit !== undefined && hit.version === version && sameBox(hit.box, box)) return hit.value;
    const value = build(snapshot, box);
    memo.set(snapshot, { version, box, value });
    return value;
  };
  const latest = (snapshot: WorldSnapshot): T => {
    const hit = memo.get(snapshot);
    return hit !== undefined && hit.version === versionOf() ? hit.value : read(snapshot);
  };
  return Object.assign(read, { latest });
}

/** The live selection the heart projection reads, paired with its memo key. */
export interface HeartSelection {
  readonly ids: () => ReadonlySet<number>;
  readonly version: () => number;
}

/** The content rules the star projection resolves; absent draws no star. */
export type StarRules = Omit<ExperienceStarInputs, 'viewer' | 'selected'>;

/** {@link LifeHeartInputs} as the factory takes it: the selection arrives live, not as a frozen set. The
 *  stars read the same selection. */
export interface HeartProjectionInputs extends Omit<LifeHeartInputs, 'selected'> {
  readonly selection?: HeartSelection | undefined;
  readonly starRules?: StarRules | undefined;
}

/** The snapshot read projections the frame loop shares across HUD/render consumers; `viewer` is the
 *  seat the HUD aggregates count for. */
export function createSnapshotProjections(
  viewer: ViewerSeat,
  buildingInfoOf: BuildingDoorInfoOf,
  roleOf: StaffRoleOf,
  fogGates: FogGates,
  mapSize: { readonly width: number; readonly height: number },
  hearts: HeartProjectionInputs,
  signpostReach?: (player: number) => SignpostReachView | null,
  inventoryVersion?: () => number,
  personJobOf?: PersonJobOf,
): {
  /** The seat's HUD figures: the summary bar's, the construction window's and the statistics'. */
  readonly hudModelFor: (snapshot: WorldSnapshot) => HudModel;
  /** `viewport` is the sprites' cull box: only buildings whose badges can draw there are read. */
  readonly doorBadgesFor: (
    snapshot: WorldSnapshot,
    viewport?: Viewport,
  ) => ReturnType<typeof computeDoorBadges>;
  /** The badges the frame last drew over `snapshot`, which are all a click can land on; the whole map's
   *  before any frame drew it. */
  readonly drawnDoorBadgesFor: (snapshot: WorldSnapshot) => ReturnType<typeof computeDoorBadges>;
  readonly constructionSignsFor: (snapshot: WorldSnapshot) => ReturnType<typeof computeConstructionSigns>;
  /** `noted` are the settlers the displayed notifications are about; a changed one is a new set. */
  readonly settlerBubblesFor: (
    snapshot: WorldSnapshot,
    noted: ReadonlySet<number>,
    viewport?: Viewport,
  ) => ReturnType<typeof computeSettlerBubbles>;
  readonly lifeHeartsFor: (
    snapshot: WorldSnapshot,
    viewport?: Viewport,
  ) => ReturnType<typeof computeLifeHearts>;
  readonly experienceStarsFor: (
    snapshot: WorldSnapshot,
    viewport?: Viewport,
  ) => ReturnType<typeof computeExperienceStars>;
  /** The buildings under the sprites' cull `viewport` whose door stands open: the same set object for as
   *  long as its members hold. */
  readonly openDoorsFor: (snapshot: WorldSnapshot, viewport: Viewport) => ReadonlySet<number>;
  /** The entrances of `owner`'s buildings the road tool lights, under the sprites' cull `viewport`. */
  readonly roadEntrancesFor: (
    snapshot: WorldSnapshot,
    owner: number,
    viewport: Viewport,
  ) => readonly PlacementOverlayCell[];
} {
  // Keyed on the viewer too: a spectator switching seats under a paused sim holds one snapshot, and
  // the fog is the viewer's, so every fog-filtered memo keys on it as well.
  const viewerVersion = (): number => {
    const seat = viewer.seat();
    if (seat !== null) signpostReach?.(seat);
    return viewer.version() + (inventoryVersion?.() ?? 0);
  };
  const hudModelFor = memoBySnapshot((snapshot: WorldSnapshot) => {
    const seat = viewer.seat();
    if (seat === null) return emptyHud(snapshot.tick);
    return buildHud(snapshot, seat, signpostReach?.(seat), personJobOf);
  }, viewerVersion);
  const heartsMemo = (): ((
    snapshot: WorldSnapshot,
    viewport?: Viewport,
  ) => ReturnType<typeof computeLifeHearts>) =>
    memoByScreen(
      (snapshot, box) => {
        const list = computeLifeHearts(
          snapshot,
          {
            isLivestockTribe: hearts.isLivestockTribe,
            playerColourOf: hearts.playerColourOf,
            selected: hearts.selection?.ids(),
            viewer: viewer.seat(),
          },
          box,
        );
        const fog = fogGates.current();
        return fog === null ? list : list.filter((h) => fogTileVisible(fog, h.x / ONE, h.y / ONE));
      },
      () => hearts.selection?.version() ?? 0,
    );
  // The hearts key on the selection; a seat switch or a team-colour change, rare beside a pick,
  // replaces the memo instead.
  let heartsViewer = viewer.version();
  let heartsColours = teamColourVersion();
  let lifeHearts = heartsMemo();
  const starRules = hearts.starRules;
  const experienceStarsFor = memoByScreen(
    (snapshot, box) => {
      if (starRules === undefined) return [];
      const stars = computeExperienceStars(
        snapshot,
        { ...starRules, viewer: viewer.seat(), selected: hearts.selection?.ids() },
        box,
      );
      const fog = fogGates.current();
      return fog === null ? stars : stars.filter((s) => fogTileVisible(fog, s.x / ONE, s.y / ONE));
    },
    () => viewer.version() + (hearts.selection?.version() ?? 0),
  );
  let notedSettlers: ReadonlySet<number> = new Set();
  let notedVersion = 0;
  const settlerBubbles = memoByScreen(
    (snapshot, box) => {
      const bubbles = computeSettlerBubbles(snapshot, pickableSeat(viewer), notedSettlers, box);
      const fog = fogGates.current();
      return fog === null ? bubbles : bubbles.filter((b) => fogTileVisible(fog, b.x / ONE, b.y / ONE));
    },
    () => viewerVersion() + notedVersion,
  );
  const doorBadges: DoorBadgeCache = { held: new Map() };
  const doorBadgesFor = memoByScreen((snapshot, box) => {
    const badges = computeDoorBadges(snapshot, buildingInfoOf, roleOf, box, doorBadges);
    const fog = fogGates.current();
    return fog === null
      ? badges
      : badges.filter((badge) => fogTileVisible(fog, badge.x / ONE, badge.y / ONE));
  }, viewerVersion);
  let openDoors: ReadonlySet<number> = new Set();
  const openDoorsFor = memoByScreen(
    (snapshot, box) => {
      if (box === undefined) return openDoors;
      const open = computeOpenDoors(snapshot, buildingInfoOf, hearts.isLivestockTribe, box);
      if (open.length !== openDoors.size || !open.every((id) => openDoors.has(id))) openDoors = new Set(open);
      return openDoors;
    },
    () => 0,
  );
  // One memo per side the road tool lays for: the player's own, or another the admin tool picks.
  const roadEntrances = new Map<number, ScreenMemo<readonly PlacementOverlayCell[]>>();
  const roadEntrancesFor = (
    snapshot: WorldSnapshot,
    owner: number,
    viewport: Viewport,
  ): readonly PlacementOverlayCell[] => {
    let memo = roadEntrances.get(owner);
    if (memo === undefined) {
      // The road tool's wash refuses fogged ground, so a fogged door is not lit. A viewport always
      // brings a box.
      memo = memoByScreen(
        (snap, box) =>
          box === undefined
            ? []
            : computeRoadEntrances(snap, buildingInfoOf, owner, box, mapSize).filter((door) =>
                fogGates.seesNode(door.col, door.row),
              ),
        () => viewerVersion() + fogGates.revision(),
      );
      roadEntrances.set(owner, memo);
    }
    return memo(snapshot, viewport);
  };
  return {
    hudModelFor,
    doorBadgesFor,
    drawnDoorBadgesFor: doorBadgesFor.latest,
    // Unfiltered: the renderer draws the signs in sight and remembers those it lost sight of.
    constructionSignsFor: memoBySnapshot((snapshot) => computeConstructionSigns(snapshot, buildingInfoOf)),
    settlerBubblesFor: (snapshot, noted, viewport) => {
      if (noted !== notedSettlers) {
        notedSettlers = noted;
        notedVersion++;
      }
      return settlerBubbles(snapshot, viewport);
    },
    experienceStarsFor,
    lifeHeartsFor: (snapshot, viewport) => {
      if (viewer.version() !== heartsViewer || teamColourVersion() !== heartsColours) {
        heartsViewer = viewer.version();
        heartsColours = teamColourVersion();
        lifeHearts = heartsMemo();
      }
      return lifeHearts(snapshot, viewport);
    },
    openDoorsFor,
    roadEntrancesFor,
  };
}
