import {
  type DoorBadge,
  type DoorBadgeRow,
  type ErasedRegion,
  GARRISON_MAST_FALLBACK_DX,
  type HouseholdKind,
} from '@open-northland/render';
import { ONE, tileToScreen } from '@open-northland/render/data';
import {
  entitiesWith,
  entityById,
  type Fixed,
  nodeOfPosition,
  positionOfNode,
  type systems,
  type TileBox,
  type WorldSnapshot,
} from '@open-northland/sim';
import type { WorkerRole } from '@open-northland/world/game/sandbox/index';
import {
  buildingLevelOf,
  buildingTypeOf,
  type HomeFamily,
  homeFamiliesOf,
  houseOf,
  isAdult,
  isFemale,
  isMakingLove,
  ownerPlayerOf,
  placedPositionOf,
  type SnapshotEntity,
  staffOf,
} from '@open-northland/world/game/snapshot/index';
import { buildingsIn } from './building-buckets.js';
import { type DoorFootprint, workerIconNode } from './building-points.js';

/**
 * Turns the snapshot into the per-building sign rows the render layer draws at a staffed building's sign
 * post, owning both the stack order and each row's click-pick settler id, so drawing and picking share
 * one list. The stack stands at the building's `GfxFlagPoint` when the content carries one, and
 * otherwise at the derived worker-icon node beside the door. A garrison draws no row: the whole post
 * flies one flag from its mast, a star per man.
 */

/** The slice of a building type the door projections need: the half-cell door offset from the placed
 *  anchor, the stable `id` used as the worker-icon override key, the extracted `GfxFlagPoint`, the mast
 *  point a garrison flag flies from, and whether settlers enter it, which only the road tool reads. */
export interface BuildingDoorInfo {
  readonly id?: string | undefined;
  readonly footprint?: DoorFootprint | undefined;
  /** Settlers walk in at the door once the building stands, as `takesSettlersIn` decides. */
  readonly entered?: boolean | undefined;
  readonly flagPoint?: { readonly x: number; readonly y: number } | undefined;
  readonly mastPoint?:
    | {
        readonly x: number;
        readonly y: number;
        readonly behindFrom?: number;
        readonly replaces?: ErasedRegion;
      }
    | undefined;
}

/** Body-relative anchors by a building's type, the house it stands as and its `Building.level`. */
export type BuildingDoorInfoOf = (
  typeId: number | undefined,
  house: systems.HouseKey | undefined,
  level: number | undefined,
) => BuildingDoorInfo | undefined;

/** The building components a badge reads; a write to any other, such as its stock, keeps the badge. */
const BADGE_READS = ['Building', 'Owner', 'Position', 'UnderConstruction', 'MakingLove'] as const;
/** The staff member's components the job a row reads is played from. */
const MEMBER_READS = ['Settler', 'Equipment'] as const;

/** A staff member's row role, read off the job he is played as; undefined for one without a job. */
export type StaffRoleOf = (member: SnapshotEntity) => WorkerRole | undefined;

/** What one building's badge was made from: the building's {@link BADGE_READS} components, its families
 *  grouping and each staff member's id and {@link MEMBER_READS}, so a building whose inputs held keeps
 *  its badge. */
interface HeldBadge {
  readonly reads: readonly unknown[];
  readonly families: readonly HomeFamily[] | undefined;
  readonly staff: readonly unknown[];
  readonly badge: DoorBadge | null;
}

/** The badges last made per building in view, kept across snapshots by one caller. */
export interface DoorBadgeCache {
  held: Map<number, HeldBadge>;
}

function sameReads(held: readonly unknown[], building: SnapshotEntity): boolean {
  let i = 0;
  for (const name of BADGE_READS) if (held[i++] !== building.components[name]) return false;
  return true;
}

const MEMBER_KEY_LENGTH = 1 + MEMBER_READS.length;

function sameStaff(held: readonly unknown[], staff: readonly SnapshotEntity[]): boolean {
  if (held.length !== staff.length * MEMBER_KEY_LENGTH) return false;
  let i = 0;
  for (const member of staff) {
    if (held[i++] !== member.id) return false;
    for (const name of MEMBER_READS) if (held[i++] !== member.components[name]) return false;
  }
  return true;
}

/** The badges of the buildings standing in `box`, ascending by building id; no box reads the whole map.
 *  With `cache`, a building whose read components, families and staff jobs held since the last call
 *  keeps its badge. */
export function computeDoorBadges(
  snapshot: WorldSnapshot,
  buildingInfoOf: BuildingDoorInfoOf,
  roleOf: StaffRoleOf,
  box?: TileBox,
  cache?: DoorBadgeCache,
): DoorBadge[] {
  const out: DoorBadge[] = [];
  const buildings = box === undefined ? entitiesWith(snapshot, 'Building') : buildingsIn(snapshot, box);
  // Only the buildings in this view are kept, so the cache never outgrows a screen.
  const kept = cache === undefined ? undefined : new Map<number, HeldBadge>();
  for (const e of buildings) {
    const staff = staffOf(snapshot, e.id);
    const families = homeFamiliesOf(snapshot, e.id);
    const held = cache?.held.get(e.id);
    if (
      held !== undefined &&
      sameReads(held.reads, e) &&
      held.families === families &&
      sameStaff(held.staff, staff)
    ) {
      kept?.set(e.id, held);
      if (held.badge !== null) out.push(held.badge);
      continue;
    }
    const badge = doorBadgeOf(snapshot, e, staff, families, buildingInfoOf, roleOf);
    if (kept !== undefined) {
      const staffKey: unknown[] = [];
      for (const member of staff) {
        staffKey.push(member.id);
        for (const name of MEMBER_READS) staffKey.push(member.components[name]);
      }
      const reads = BADGE_READS.map((name) => e.components[name]);
      kept.set(e.id, { reads, families, staff: staffKey, badge });
    }
    if (badge !== null) out.push(badge);
  }
  if (cache !== undefined && kept !== undefined) cache.held = kept;
  return out;
}

function doorBadgeOf(
  snapshot: WorldSnapshot,
  e: SnapshotEntity,
  staff: readonly SnapshotEntity[],
  families: readonly HomeFamily[] | undefined,
  buildingInfoOf: BuildingDoorInfoOf,
  roleOf: StaffRoleOf,
): DoorBadge | null {
  const counts = staffTallyOf(staff, roleOf);
  const hearts = isMakingLove(e);
  if (counts === undefined && families === undefined && !hearts) return null;
  // No flag over a foundation: the mast point is the finished tower's, some 239 px up, and the sim
  // refuses an unbuilt post anyway.
  const garrison = e.components.UnderConstruction === undefined ? (counts?.garrison ?? 0) : 0;
  const pos = placedPositionOf(e);
  if (pos === undefined) return null;
  const info = buildingInfoOf(buildingTypeOf(e), houseOf(e), buildingLevelOf(e));
  const player = ownerPlayerOf(e);

  // Bottom to top: family banners, then worker discs, then the carrier pennants.
  const rows: DoorBadgeRow[] = [];
  for (const family of families ?? []) {
    const settler = selectableResident(snapshot, family);
    rows.push({ role: householdKindOf(family), ...(settler !== undefined ? { settler } : {}) });
  }
  for (const id of counts?.craftsmen ?? []) rows.push({ role: 'craftsman', settler: id });
  for (const id of counts?.gatherers ?? []) rows.push({ role: 'gatherer', settler: id });
  for (const id of counts?.carriers ?? []) rows.push({ role: 'carrier', settler: id });

  const anchor = anchorOf(pos, info);
  return {
    id: e.id,
    ...anchor,
    ...(player !== undefined ? { player } : {}),
    rows,
    ...(hearts ? { hearts } : {}),
    ...(garrison > 0 ? { garrison: { stars: garrison, ...mastOf(info, anchor) } } : {}),
  };
}

interface StaffTally {
  readonly craftsmen: number[];
  readonly carriers: number[];
  readonly gatherers: number[];
  garrison: number;
}

/** A building's staff by role, each list ascending by id like the staff; undefined when no member holds
 *  a job, so the building shows no worker row. */
function staffTallyOf(staff: readonly SnapshotEntity[], roleOf: StaffRoleOf): StaffTally | undefined {
  let tally: StaffTally | undefined;
  for (const e of staff) {
    const role = roleOf(e);
    if (role === undefined) continue;
    tally ??= { craftsmen: [], carriers: [], gatherers: [], garrison: 0 };
    switch (role) {
      case 'carrier':
        tally.carriers.push(e.id);
        break;
      case 'gatherer':
        tally.gatherers.push(e.id);
        break;
      // Counted rather than bucketed: the post flies one flag, and its soldiers stay unpickable inside.
      case 'garrison':
        tally.garrison++;
        break;
      case 'craftsman':
        tally.craftsmen.push(e.id);
        break;
    }
  }
  return tally;
}

/** Both anchors reach the layer as the building's position plus a screen-px offset, so the layer
 *  depth-sorts the chain with its house; a node anchor behind the house would sort it into the body. */
function anchorOf(
  pos: { readonly x: Fixed; readonly y: Fixed },
  info: BuildingDoorInfo | undefined,
): Pick<DoorBadge, 'x' | 'y' | 'dx' | 'dy'> {
  if (info?.flagPoint !== undefined) {
    return { x: pos.x, y: pos.y, dx: info.flagPoint.x, dy: info.flagPoint.y };
  }
  const node = workerIconNode(info?.footprint, nodeOfPosition(pos.x, pos.y), info?.id);
  const npos = positionOfNode(node.hx, node.hy);
  const from = tileToScreen(pos.x / ONE, pos.y / ONE);
  const to = tileToScreen(npos.x / ONE, npos.y / ONE);
  return { x: pos.x, y: pos.y, dx: to.x - from.x, dy: to.y - from.y };
}

/** Where the garrison flag is planted: the type's mast point, else beside the sign post the badges
 *  stand on, so a mastless post's flag does not cover the rows a click has to reach. */
function mastOf(
  info: BuildingDoorInfo | undefined,
  post: Pick<DoorBadge, 'dx' | 'dy'>,
): Omit<NonNullable<DoorBadge['garrison']>, 'stars'> {
  const mast = info?.mastPoint;
  if (mast !== undefined) {
    const { x: dx, y: dy, behindFrom, replaces } = mast;
    return {
      dx,
      dy,
      ...(behindFrom !== undefined ? { behindFromDy: behindFrom } : {}),
      ...(replaces !== undefined ? { replaces } : {}),
    };
  }
  return { dx: (post.dx ?? 0) + GARRISON_MAST_FALLBACK_DX, dy: post.dy ?? 0 };
}

/** Parents raising a child read 'family', a childless pair 'couple', anyone alone 'single'. */
function householdKindOf(family: HomeFamily): HouseholdKind {
  if (family.adults > 0 && family.minors > 0) return 'family';
  if (family.adults >= 2) return 'couple';
  return 'single';
}

/** A click on the banner selects the adult female of a couple, else the lone resident. */
function selectableResident(snapshot: WorldSnapshot, family: HomeFamily): number | undefined {
  if (family.adults >= 2) {
    for (const id of family.members) {
      const member = entityById(snapshot, id);
      if (member !== undefined && isAdult(member) && isFemale(member)) return id;
    }
  }
  return family.members[0];
}
