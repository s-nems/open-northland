import { UNLOADED_GOOD_TYPE } from '@open-northland/data';
import {
  collectPositioned,
  type EntitySnapshot,
  entityById,
  isPositioned,
  type WorldSnapshot,
} from '@open-northland/sim';
import type { GhostSource } from '../../fog/index.js';
import {
  isVisible,
  ONE,
  tileToScreen,
  tileToScreenX,
  tileToScreenY,
  type Viewport,
} from '../../projection/index.js';
import type { ElevationField } from '../../terrain/index.js';
import {
  type EntityKind,
  type MutableSpriteDrawItem,
  type SpriteDrawItem,
  unsetDrawField,
} from '../draw-item.js';
import { type HolyFireLookup, holyFireOverlays } from '../holy-fire.js';
import type { InHousePose, InHouseProgramLookup } from '../in-house.js';
import { palisadeLayoutOf } from '../palisades/connections.js';
import { type FiringPostLookup, ShotLaunches, type ShotShapeLookup } from '../projectiles/launch.js';
import {
  craftAnchorOf,
  inHouseDrawAt,
  STANDING_POSE,
  settlerPose,
  shelfAnchorOf,
  vehiclePose,
} from '../settler-pose.js';
import { signpostLinkIds } from '../signpost-boards.js';
import { isIndoorSettler, targetPositionsOf } from '../snapshot-index.js';
import {
  classify,
  type PlayedJobOf,
  readPosition,
  readProjectilePositionAt,
  vehicleDrawTile,
} from '../snapshot-readers/index.js';
import { pushEffectItems, pushGhostItems } from './collect-fields.js';
import { CullAnchors } from './cull-anchors.js';
import type { SpriteDepthOrder } from './depth-order.js';
import { DrawList } from './draw-list.js';
import { anchorTileBox, emitEntities, emitShotsInFlight } from './entity-source.js';
import { assembleItem, type SceneBuild } from './item-assembly.js';
import { isSelfContainedKind, type OwnItems, ownsItsItem, type SceneItemMemo } from './item-memo.js';
import { collectRebuiltPositioned, type TouchedIds, touchedIdsOf } from './scene-feeds.js';

/** Whether a ref is alive (drawable) this frame. A `ReadonlySet` satisfies it; the viewport build
 *  serves it without materializing the map-wide set, which is why it is not a set type. */
export interface LiveRefs {
  has(ref: number): boolean;
}

export interface SpriteScene {
  readonly items: SpriteDrawItem[];
  /** Membership over every drawable entity before the cull: a ref answering false has died, one
   *  answering true but absent from {@link items} is merely off-screen. The viewport build's view reads
   *  the snapshot's position index, which a mirror advances in place, so it answers for the mirror's
   *  newest snapshot. */
  readonly liveRefs: LiveRefs;
  /** Present on a spliced build: per item of {@link items}, 1 for a self-contained item kept from the
   *  last build (its entity untouched since and still in view), 0 for an item this build emitted. */
  readonly kept?: Uint8Array;
  /** Present on a spliced build: the self-contained entities whose last-build items it dropped, because
   *  a delta touched them, their withheld state changed, or they left the view. */
  readonly releasedStatics?: ReadonlySet<number>;
}

/** Every field accepts an explicit `undefined` so callers can pass through their own optionals. */
export interface SpriteSceneOptions {
  /** The (margin-inflated) world-space camera box - cull to it; absent = emit every sprite. With it
   *  (and no `onlyRefs`) the build reads only the snapshot's positioned entities under the box. */
  readonly viewport?: Viewport | undefined;
  /** The map's terrain-height field; absent/flat = no lift. */
  readonly elevation?: ElevationField | undefined;
  /** Entities the retained static map-object layer draws instead (a decoded map's virgin resource nodes) -
   *  skipped entirely: no draw item, excluded from {@link SpriteScene.liveRefs}. */
  readonly staticRefs?: ReadonlySet<number> | undefined;
  /** Entities not drawn for now: those waiting for a presentation over them to end (a felled tree's
   *  trunk pile and stump under its falling clip) or hidden from the viewer. Skipped like
   *  {@link staticRefs}. */
  readonly withheldRefs?: ReadonlySet<number> | undefined;
  /** Buildings whose door stands open ({@link DrawItem.doorOpen}). A change hands a new set. */
  readonly openDoors?: ReadonlySet<number> | undefined;
  /** The fog-of-war cull; absent = no fog. An entity whose tile it rejects is treated like a
   *  viewport-culled one: no draw item, but kept live so its pooled sprite survives until the fog
   *  lifts. */
  readonly fogVisible?: ((tileX: number, tileY: number) => boolean) | undefined;
  /** Version of {@link fogVisible}'s answers: a build may keep last build's self-contained items only
   *  under the same one. Absent with a fog cull, every build emits every entity. */
  readonly fogEpoch?: number | undefined;
  /** The viewer's remembered statics, drawn dimmed on explored ground; every drawable ghost, on screen
   *  or not, answers live in {@link SpriteScene.liveRefs}, so a dead entity keeps its pooled sprite for
   *  as long as the memory draws. A ref never yields two items: the store holds no record on visible
   *  ground, the fog cull drops live items elsewhere, and a vehicle drawn live suppresses its ghost. */
  readonly ghosts?: GhostSource | undefined;
  /** Keep settlers that are inside a building, forced to the `idle` standing pose. The map hides these
   *  (observed original: off-duty workers wait in the house). Approximation: how the original's
   *  building window presents one indoors is unverified. */
  readonly keepIndoorSettlers?: boolean;
  /** Keep the riders aboard a vehicle, which stand nowhere on the map: each stands still on its
   *  vehicle's spot, for a figure drawn outside the map. */
  readonly keepAboardRiders?: boolean;
  /** The details-panel portrait's subject: emitted even when the viewport/fog cull or the
   *  indoor-settler suppression would drop it, so its live cutout never blanks. Absent = no portrait
   *  open. */
  readonly portraitRef?: number | undefined;
  /** The building the portrait's settler subject is inside. With it named, a subject nothing
   *  choreographs in there is left hidden (no frozen figure over the panel's backdrop) and the building
   *  is emitted through the cull in its place, so the portrait can frame the house the person went into. */
  readonly portraitHouse?: number | undefined;
  /** The other portrait insets' subjects (buildings a window frames, the vehicle a portrait subject
   *  rides): emitted through the viewport and fog culls like {@link portraitRef}, `portraitOnly` when the
   *  main map would have dropped them. */
  readonly insetRefs?: readonly number[] | undefined;
  /** Owner slot → team-colour slot, when a map's roster recolours players away from the slot-id
   *  default. Absent = identity. */
  readonly playerColourOf?: ((player: number) => number) | undefined;
  /** The indoor craft choreography. A worker whose `(tribe, job, action)` it does not choreograph - or
   *  every worker, when it is absent - stays hidden inside its house. */
  readonly inHousePrograms?: InHouseProgramLookup | undefined;
  /** Source-authored home anchors and the resolved looping flame effect. */
  readonly holyFire?: HolyFireLookup | undefined;
  /** The measured firing posts garrison shots leave from. */
  readonly firingPosts?: FiringPostLookup | undefined;
  /** The arrow each trade looses; absent draws every arrow as authored. */
  readonly shotShapes?: ShotShapeLookup | undefined;
  /** The job a settler is played as, which its look, palette and arrow key by; absent, its trade. */
  readonly playedJobOf?: PlayedJobOf | undefined;
}

/**
 * `onlyRefs` narrows {@link SpriteScene.liveRefs} too, which is why it is not on
 * {@link SpriteSceneOptions}: the retained pool's reconcile would read a narrowed set as "everything
 * else died" and destroy the map's sprites.
 */
export interface DrawListOptions extends SpriteSceneOptions {
  /** Emit draw items for these entities only; absent = every entity. The snapshot-wide lookups still
   *  cover the whole snapshot, so indoor state and target-derived facing resolve exactly as on the map. */
  readonly onlyRefs?: ReadonlySet<number> | undefined;
}

/** The depth-sorted sprite draw list alone, without terrain. An item is kept iff its screen anchor is
 *  inside the already margin-inflated `viewport` box. */
export function buildSpriteScene(snapshot: WorldSnapshot, opts: DrawListOptions = {}): SpriteDrawItem[] {
  return collectScene(snapshot, opts).items;
}

/**
 * Build the draw list and the pre-cull liveness view in one pass, so a caller needing both does not
 * classify every entity twice per frame. The emitted order is total and stable, so neither culling nor
 * the entity source (full walk or the position index's arbitrary bucket order) changes the list.
 */
export function collectSpriteScene(
  snapshot: WorldSnapshot,
  opts: SpriteSceneOptions = {},
  order?: SpriteDepthOrder,
  memo?: SceneItemMemo,
  incremental?: IncrementalScene,
): SpriteScene {
  return collectScene(snapshot, opts, order, memo, incremental);
}

/** What the self-contained items of a build depend on besides their own entities. */
interface StaticInputs {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
  readonly elevation: ElevationField | undefined;
  readonly staticRefs: ReadonlySet<number> | undefined;
  readonly staticCount: number;
  /** Not compared: a build splices the refs it gained or lost (see {@link withheldChanges}). */
  readonly withheldRefs: ReadonlySet<number> | undefined;
  readonly fogVisible: SpriteSceneOptions['fogVisible'];
  readonly fogEpoch: number | undefined;
  readonly playerColourOf: SpriteSceneOptions['playerColourOf'];
  /** The portrait subjects, forced through the culls and kept out of the static run. */
  readonly subjects: readonly number[];
}

/** What a build's static run rests on, or null for a build that can neither keep nor splice one: without a
 *  view box, narrowed to some entities, keeping settlers the map hides, or under a fog cull with no
 *  version to tell its answers by. */
function staticInputsOf(opts: DrawListOptions, subjects: readonly number[]): StaticInputs | null {
  const { viewport, elevation, staticRefs, withheldRefs, fogVisible, fogEpoch, playerColourOf } = opts;
  if (
    viewport === undefined ||
    opts.onlyRefs !== undefined ||
    opts.keepIndoorSettlers === true ||
    opts.keepAboardRiders === true ||
    (fogVisible !== undefined && fogEpoch === undefined)
  )
    return null;
  return {
    minX: viewport.minX,
    minY: viewport.minY,
    maxX: viewport.maxX,
    maxY: viewport.maxY,
    elevation,
    staticRefs,
    staticCount: staticRefs?.size ?? 0,
    withheldRefs,
    fogVisible,
    fogEpoch,
    playerColourOf,
    subjects,
  };
}

function sameRefs(a: readonly number[], b: readonly number[]): boolean {
  return a.length === b.length && a.every((ref, i) => ref === b[i]);
}

/** Everything but the view box: a build across a pan or zoom keeps the run under the new box. */
function sameStaticInputs(a: StaticInputs, b: StaticInputs): boolean {
  return (
    a.elevation === b.elevation &&
    a.staticRefs === b.staticRefs &&
    a.staticCount === b.staticCount &&
    a.fogVisible === b.fogVisible &&
    a.fogEpoch === b.fogEpoch &&
    a.playerColourOf === b.playerColourOf &&
    sameRefs(a.subjects, b.subjects)
  );
}

function sameView(a: Viewport, b: Viewport): boolean {
  return a.minX === b.minX && a.minY === b.minY && a.maxX === b.maxX && a.maxY === b.maxY;
}

function boxesOverlap(a: Viewport, b: Viewport): boolean {
  return a.minX <= b.maxX && b.minX <= a.maxX && a.minY <= b.maxY && b.minY <= a.maxY;
}

/** The parts of `view` outside the overlapping `previous` box, as up to four boxes (left and right full
 *  height, then top and bottom between them): where a pan or zoom shows ground the last build did not. */
function exposedBoxes(view: Viewport, previous: Viewport): Viewport[] {
  const out: Viewport[] = [];
  const { minX, minY, maxX, maxY } = view;
  if (minX < previous.minX) out.push({ minX, minY, maxX: Math.min(maxX, previous.minX), maxY });
  if (maxX > previous.maxX) out.push({ minX: Math.max(minX, previous.maxX), minY, maxX, maxY });
  const innerMinX = Math.max(minX, previous.minX);
  const innerMaxX = Math.min(maxX, previous.maxX);
  if (minY < previous.minY)
    out.push({ minX: innerMinX, minY, maxX: innerMaxX, maxY: Math.min(maxY, previous.minY) });
  if (maxY > previous.maxY)
    out.push({ minX: innerMinX, minY: Math.max(minY, previous.maxY), maxX: innerMaxX, maxY });
  return out;
}

/**
 * A scene build's self-contained items (`SceneItemMemo`'s kinds), kept across builds whose views
 * overlap as a run sorted like the draw list: a build re-emits only the entities a delta touched, those
 * a pan or zoom uncovered and the kinds that read more than their own entity, and merges them into the
 * run instead of emitting every entity under the view again. Held by one build loop; the touch log it
 * drains is shared by the snapshot lineage.
 */
export class IncrementalScene {
  statics: readonly SpriteDrawItem[] = [];
  /** The refs of {@link statics}, so a build asks whether a touched entity stands in the run at all
   *  before it walks the run to drop it. */
  readonly staticRefs = new Set<number>();
  /** The last build's other items, sorted like the draw list, and the snapshot they were emitted from:
   *  a pan over that same snapshot keeps the ones the new view still shows instead of emitting them. */
  others: readonly SpriteDrawItem[] = [];
  othersSnapshot: WorldSnapshot | null = null;
  readonly anchors = new CullAnchors();
  /** Where each arrow in flight left from, kept until it lands. */
  readonly launches = new ShotLaunches();
  inputs: StaticInputs | null = null;
  touched: TouchedIds | null = null;
  /** Whether the last build spliced the run rather than rebuilding it. */
  spliced = false;

  clear(): void {
    this.statics = [];
    this.staticRefs.clear();
    this.others = [];
    this.othersSnapshot = null;
    this.anchors.reset();
    this.launches.clear();
    this.inputs = null;
    this.touched = null;
  }
}

/** Depth, then ref: the order every build sorts its draw list in. */
function drawOrder(a: SpriteDrawItem, b: SpriteDrawItem): number {
  return a.depth - b.depth || a.ref - b.ref;
}

/** Where a merge carries the kept flags: the left run's per item, and the merged order's to write. */
interface MergeFlags {
  readonly leftKept: Uint8Array;
  readonly kept: Uint8Array;
}

/** Two runs sorted by {@link drawOrder} merged into one, as sorting their union would order it. With
 *  `flags`, the left run's items carry their `leftKept` flag into `kept`, which starts zeroed, and the
 *  right run's stay 0. */
function mergeSorted(
  left: readonly SpriteDrawItem[],
  right: readonly SpriteDrawItem[],
  flags?: MergeFlags,
): SpriteDrawItem[] {
  const out = new Array<SpriteDrawItem>(left.length + right.length);
  const leftKept = flags?.leftKept;
  const kept = flags?.kept;
  let i = 0;
  let j = 0;
  let k = 0;
  let a = left[0];
  let b = right[0];
  while (a !== undefined && b !== undefined) {
    // `drawOrder(a, b) <= 0` for the finite depths draw items carry, spelled out: it runs once per item.
    if (a.depth < b.depth || (a.depth === b.depth && a.ref <= b.ref)) {
      if (kept !== undefined && leftKept !== undefined && leftKept[i] === 1) kept[k] = 1;
      out[k++] = a;
      a = left[++i];
    } else {
      out[k++] = b;
      b = right[++j];
    }
  }
  for (; a !== undefined; a = left[++i]) {
    if (kept !== undefined && leftKept !== undefined && leftKept[i] === 1) kept[k] = 1;
    out[k++] = a;
  }
  for (; b !== undefined; b = right[++j]) out[k++] = b;
  return out;
}

const NO_REFS: ReadonlySet<number> = new Set();

/** The refs one withheld set holds and the other does not: the entities whose items a build that
 *  splices across the change must emit again, as if a delta touched them. Each owner change hands a new
 *  set, so equal identity means no change. */
function withheldChanges(
  before: ReadonlySet<number> | undefined,
  after: ReadonlySet<number> | undefined,
): ReadonlySet<number> {
  if (before === after) return NO_REFS;
  const changed = new Set<number>();
  for (const ref of before ?? NO_REFS) if (after?.has(ref) !== true) changed.add(ref);
  for (const ref of after ?? NO_REFS) if (before?.has(ref) !== true) changed.add(ref);
  return changed;
}

/** Whether a build keeps `item` in its static run: exactly the items a spliced build's released statics
 *  answer for, so only these may stand unvisited between builds. */
export function isStaticItem(item: SpriteDrawItem): boolean {
  return item.kind !== 'craftfx' && isSelfContainedKind(item.kind, item.isFlag) && item.ghost !== true;
}

/** Whether `refs` holds any id of `ids`, the smaller set by far. */
function holdsAny(refs: ReadonlySet<number>, ids: ReadonlySet<number>): boolean {
  for (const id of ids) if (refs.has(id)) return true;
  return false;
}

/**
 * Take the `dropped` entities out of the held static run, with the items a view moved to `movedTo` no
 * longer shows, whose refs join `left`, and merge the sorted `fresh` items in. Answers, per item of the
 * new run, 1 for one the last build held.
 */
function spliceStatics(
  incremental: IncrementalScene,
  fresh: readonly SpriteDrawItem[],
  dropped: ReadonlySet<number>,
  movedTo: Viewport | undefined,
  left: number[],
): Uint8Array {
  const held = incremental.statics;
  const runRefs = incremental.staticRefs;
  // Most deltas touch no self-contained entity under the view: the run stands as it was. A static item's
  // cull point is its own anchor, so the run keeps an item exactly when the view still shows it.
  const kept =
    movedTo !== undefined
      ? held.filter((i) => {
          if (dropped.has(i.ref)) return false;
          if (isVisible(movedTo, i.x, i.y)) return true;
          left.push(i.ref);
          return false;
        })
      : !holdsAny(runRefs, dropped)
        ? held
        : held.filter((i) => !dropped.has(i.ref));
  if (kept !== held) {
    for (const id of dropped) runRefs.delete(id);
    for (const id of left) runRefs.delete(id);
  }
  for (const item of fresh) runRefs.add(item.ref);
  const flags = new Uint8Array(kept.length + fresh.length);
  if (fresh.length === 0) {
    flags.fill(1);
    incremental.statics = kept;
    return flags;
  }
  const leftKept = new Uint8Array(kept.length).fill(1);
  incremental.statics = mergeSorted(kept, fresh, { leftKept, kept: flags });
  return flags;
}

const NO_ITEMS: readonly MutableSpriteDrawItem[] = [];
const NO_IDS: readonly number[] = [];
const NO_ENTITIES: readonly (EntitySnapshot | undefined)[] = [];

/** `held` while every entity its extras were read from is still the one they were read from. */
function standingOwnItems(snapshot: WorldSnapshot, held: OwnItems | undefined): OwnItems | undefined {
  if (held === undefined) return undefined;
  for (let i = 0; i < held.readIds.length; i++) {
    if (entityById(snapshot, held.readIds[i] ?? Number.NaN) !== held.reads[i]) return undefined;
  }
  return held;
}

/** What an emission of `entity` just made: `item`, and the extras `list` took from `firstPushed` on (a
 *  signpost's boards, which read the posts it links to). */
function ownItemsOf(
  snapshot: WorldSnapshot,
  entity: EntitySnapshot,
  kind: EntityKind,
  item: MutableSpriteDrawItem,
  list: DrawList,
  firstPushed: number,
): OwnItems {
  if (kind !== 'signpost') return { item, extras: NO_ITEMS, readIds: NO_IDS, reads: NO_ENTITIES };
  const extras: MutableSpriteDrawItem[] = [];
  for (let i = firstPushed; i < list.size; i++) {
    const pushed = list.at(i);
    if (pushed !== undefined) extras.push(pushed);
  }
  const readIds = signpostLinkIds(entity.components);
  return { item, extras, readIds, reads: readIds.map((id) => entityById(snapshot, id)) };
}

const openDoorTwins = new WeakMap<SpriteDrawItem, SpriteDrawItem>();

/** `item` with its door open: one twin per item, so a building holding its item holds its open twin
 *  too and the pool rebinds only when the door moves. */
function withOpenDoor(item: SpriteDrawItem): SpriteDrawItem {
  let twin = openDoorTwins.get(item);
  if (twin === undefined) {
    twin = { ...item, doorOpen: true };
    openDoorTwins.set(item, twin);
  }
  return twin;
}

/** Reused query outputs of the incremental build. */
const rebuiltCandidates: EntitySnapshot[] = [];
const exposedCandidates: EntitySnapshot[] = [];

function collectScene(
  snapshot: WorldSnapshot,
  opts: DrawListOptions,
  order?: SpriteDepthOrder,
  memo?: SceneItemMemo,
  incremental?: IncrementalScene,
): SpriteScene {
  const {
    viewport,
    elevation,
    staticRefs,
    withheldRefs,
    openDoors,
    fogVisible,
    ghosts,
    keepIndoorSettlers,
    keepAboardRiders,
    portraitRef,
    portraitHouse,
    insetRefs,
    playerColourOf,
    inHousePrograms,
    holyFire,
    firingPosts,
    shotShapes,
    playedJobOf,
  } = opts;
  const list = order?.list ?? new DrawList();
  list.begin();
  const collected = new Set<number>();
  const posByRef = targetPositionsOf(snapshot);
  // Vehicles are the one ghost kind that moves: one driven out of its fogged memory into sight draws live
  // while its memory, kept until its cell is re-seen, still holds it. Allocated on first need.
  let liveVehicles: Set<number> | undefined;
  const build: SceneBuild = {
    snapshot,
    list,
    collected,
    posByRef,
    elevation,
    playerColourOf,
    palisades: palisadeLayoutOf(snapshot, elevation),
    launch: { snapshot, posts: firingPosts, shapes: shotShapes, playedJobOf, held: incremental?.launches },
    playedJobOf,
  };
  incremental?.launches.forgetLanded(snapshot);

  memo?.begin(elevation, playerColourOf);
  const anchors = incremental?.anchors;
  /** `shownBefore`: the last build's view over this same snapshot, whose entities it already decided. */
  const emit = (entity: EntitySnapshot, indexed: boolean, shownBefore?: Viewport): void => {
    // Drawn by the retained static layer instead, or not yet - skip before paying for a classify.
    if (staticRefs?.has(entity.id) || withheldRefs?.has(entity.id)) return;
    const isPortrait =
      (portraitRef !== undefined && entity.id === portraitRef) ||
      (portraitHouse !== undefined && entity.id === portraitHouse) ||
      (insetRefs?.includes(entity.id) ?? false);
    // The liveness view already answers for an indexed entity; a portrait subject is collected all the
    // same, which tells the forced emission it was drawn.
    const collects = !indexed || isPortrait;
    const known = isPortrait ? undefined : memo?.get(entity);
    if (known !== undefined) {
      if (collects) collected.add(entity.id);
      if (viewport !== undefined && !isVisible(viewport, known.screen.x, known.screen.y)) return;
      if (fogVisible !== undefined && !fogVisible(known.tileX, known.tileY)) return;
      known.item ??= assembleItem(
        build,
        entity,
        known.kind,
        known.tileX,
        known.tileY,
        known.screen,
        STANDING_POSE,
      );
      list.push(known.item);
      return;
    }
    const components = entity.components;
    const kind = classify(components);
    if (kind === null) return;
    const aboard =
      kind === 'settler' && keepAboardRiders === true ? aboardVehicleOf(snapshot, components) : null;
    // A shot in flight has no Position: it draws where its chord puts it at this snapshot's tick.
    const pos =
      kind === 'projectile'
        ? readProjectilePositionAt(components, snapshot.tick)
        : (readPosition(components, snapshot.tick) ??
          (aboard === null ? null : readPosition(aboard.components, snapshot.tick)));
    if (pos === null) return;
    if (collects) collected.add(entity.id);
    // An indoor settler stays live and pooled but draws nothing, unless kept or forced here - or unless
    // it is performing a craft the content choreographs, which the house then shows it doing. The portrait
    // subject resolves its craft too, or selecting a craftsman would empty his workshop. Only the anchor is
    // resolved here; the choreography itself waits until the cull below has kept the worker. Outdoors, a
    // lift off a shelf the content choreographs at the house (the well pump) anchors on the house the same.
    const indoorSettler = kind === 'settler' && isIndoorSettler(snapshot, components);
    const hiddenIndoors = indoorSettler && keepIndoorSettlers !== true;
    const outdoorSettler = kind === 'settler' && !indoorSettler && aboard === null;
    const craft = hiddenIndoors
      ? craftAnchorOf(components, posByRef, snapshot.tick, playedJobOf)
      : outdoorSettler
        ? shelfAnchorOf(components, posByRef, snapshot.tick, inHousePrograms, elevation, playedJobOf)
        : undefined;
    if (hiddenIndoors && craft === undefined && !isPortrait) return;
    // A driving vehicle draws part-way along its leg; everything else stands on its Position.
    const drawn = kind === 'vehicle' ? vehicleDrawTile(components, pos) : undefined;
    const tileX = craft?.tileX ?? drawn?.x ?? pos.x / ONE;
    const tileY = craft?.tileY ?? drawn?.y ?? pos.y / ONE;
    const screen = tileToScreen(tileX, tileY);
    if (shownBefore !== undefined && isVisible(shownBefore, screen.x, screen.y)) return;
    const record = isPortrait ? undefined : memo?.remember(entity, kind, tileX, tileY, screen);
    // Culls on the drawn anchor; the caller pre-inflates the box to cover a tall sprite's extent, so a
    // building straddling the edge still draws.
    const offscreen = viewport !== undefined && !isVisible(viewport, screen.x, screen.y);
    if (offscreen && !isPortrait) return;
    // After the viewport cull on purpose: the fog probe costs a mask lookup per call, so it runs for
    // the few on-screen entities, not the map.
    const fogged = fogVisible !== undefined && !fogVisible(tileX, tileY);
    if (fogged && !isPortrait) return;

    const inHouse = craft !== undefined ? inHouseDrawAt(craft, inHousePrograms) : undefined;
    if (craft !== undefined && inHouse === undefined && !isPortrait) return;
    // The portrait subject inside a house nothing shows it in: with the house named, the house stands in.
    if (isPortrait && hiddenIndoors && inHouse === undefined && portraitHouse !== undefined) return;
    const pose =
      inHouse?.pose ??
      (outdoorSettler
        ? settlerPose(components, tileX, tileY, posByRef)
        : kind === 'vehicle'
          ? vehiclePose(components)
          : STANDING_POSE);
    const firstPushed = list.size;
    // A settler standing idle outdoors, pulling no cart, reads nothing but itself either.
    const standsAlone =
      kind === 'settler' &&
      pose.state === 'idle' &&
      pose.actingAtomic === null &&
      inHouse === undefined &&
      !indoorSettler &&
      aboard === null &&
      !('HaulingCart' in components);
    const owns = memo !== undefined && !isPortrait && (standsAlone || ownsItsItem(kind));
    const own = owns ? standingOwnItems(snapshot, memo.ownItems(entity)) : undefined;
    let item: MutableSpriteDrawItem;
    if (own !== undefined) {
      for (const extra of own.extras) {
        collected.add(extra.ref);
        list.push(extra);
      }
      item = own.item;
    } else {
      item = assembleItem(build, entity, kind, tileX, tileY, screen, pose);
      if (owns) memo.holdOwnItems(entity, ownItemsOf(snapshot, entity, kind, item, list, firstPushed));
    }
    if (record !== undefined) record.item = item;
    // Being choreographed excuses only the indoor hiding: the portrait frames the worker at his craft
    // instead of soloing a hidden sprite, but an offscreen or fogged subject still draws for it alone.
    if (isPortrait && (offscreen || fogged || (indoorSettler && inHouse === undefined)))
      item.portraitOnly = true;
    // A subject kept only for the portrait stages nothing: its effects would paint on the map the culls
    // just kept it off.
    const stagesEffects = item.portraitOnly !== true;
    if (inHouse !== undefined) {
      applyInHousePose(item, inHouse.inHouse, outdoorSettler);
      if (stagesEffects) pushEffectItems(list, collected, item, inHouse.overlays, screen, tileX, tileY);
    }
    // Only a kept or forced settler gets this far indoors without a craft to show, and only a kept rider
    // aboard: both stand still, as the vehicle carries a rider and plays no idle for it.
    else if (indoorSettler || aboard !== null) item.frozen = true;
    if (kind === 'building' && stagesEffects) {
      const fire = holyFireOverlays(snapshot, entity.id, components, holyFire);
      pushEffectItems(list, collected, item, fire, screen, tileX, tileY);
    }
    if (kind === 'vehicle' && item.portraitOnly !== true) {
      liveVehicles ??= new Set();
      liveVehicles.add(entity.id);
    }
    list.push(kind === 'building' && openDoors?.has(entity.id) === true ? withOpenDoor(item) : item);
    if (anchors !== undefined && !isSelfContainedKind(kind, 'DeliveryFlag' in entity.components)) {
      for (let i = firstPushed; i < list.size; i++) {
        const pushed = list.at(i);
        if (pushed !== undefined) anchors.record(pushed, screen.x, screen.y);
      }
    }
  };

  const touched = incremental === undefined ? undefined : touchedIdsOf(snapshot);
  // A portrait forces its subjects through the culls, which a kept run cannot answer for: every build
  // emits them afresh, and the run never holds one.
  const subjects: number[] = [...(insetRefs ?? [])];
  if (portraitRef !== undefined) subjects.push(portraitRef);
  if (portraitHouse !== undefined) subjects.push(portraitHouse);
  const inRun = (item: SpriteDrawItem): boolean => isStaticItem(item) && !subjects.includes(item.ref);
  const inputs = incremental === undefined ? null : staticInputsOf(opts, subjects);
  const splices =
    incremental !== undefined &&
    touched !== undefined &&
    viewport !== undefined &&
    inputs !== null &&
    incremental.inputs !== null &&
    incremental.touched === touched &&
    sameStaticInputs(incremental.inputs, inputs) &&
    boxesOverlap(incremental.inputs, inputs);

  let liveRefs: LiveRefs;
  let items: SpriteDrawItem[];
  let keptFlags: Uint8Array | undefined;
  let releasedStatics: ReadonlySet<number> | undefined;
  if (splices && viewport !== undefined && touched !== undefined && incremental !== undefined) {
    const previous = incremental.inputs;
    const withheld = withheldChanges(previous?.withheldRefs, withheldRefs);
    const viewMoved = previous !== null && !sameView(previous, viewport);
    // Over an unchanged snapshot the other kinds' items stand too: a pan keeps those the new view still
    // shows and emits only the entities its uncovered strips bring in.
    const keptOthers =
      viewMoved &&
      subjects.length === 0 &&
      incremental.othersSnapshot === snapshot &&
      touched.ids.size === 0 &&
      withheld.size === 0
        ? keepShownOthers(incremental, viewport, collected)
        : undefined;
    if (keptOthers !== undefined && previous !== null) {
      for (const item of keptOthers) {
        if (item.kind !== 'vehicle') continue;
        liveVehicles ??= new Set();
        liveVehicles.add(item.ref);
      }
      const seen = new Set<number>();
      for (const box of exposedBoxes(viewport, previous)) {
        const count = collectRebuiltPositioned(snapshot, anchorTileBox(box), rebuiltCandidates);
        for (let i = 0; i < count; i++) {
          const entity = rebuiltCandidates[i];
          if (entity === undefined || seen.has(entity.id)) continue;
          seen.add(entity.id);
          emit(entity, true, previous);
        }
      }
      emitShotsInFlight(snapshot, (shot) => emit(shot, false, previous));
    } else {
      incremental.anchors.reset();
      // The kinds rebuilt every build, then the self-contained entities the deltas touched since.
      const count = collectRebuiltPositioned(snapshot, anchorTileBox(viewport), rebuiltCandidates);
      for (let i = 0; i < count; i++) {
        const entity = rebuiltCandidates[i];
        if (entity !== undefined) emit(entity, true);
      }
      emitShotsInFlight(snapshot, (shot) => emit(shot, false));
    }
    const emitTouched = (id: number): void => {
      const entity = entityById(snapshot, id);
      if (entity === undefined) return;
      // A self-contained kind draws on its own Position, the anchor its cull reads: the log names the
      // whole map, and one off the view emits nothing.
      const pos = readPosition(entity.components, snapshot.tick);
      if (pos === null) return;
      if (!isVisible(viewport, tileToScreenX(pos.x / ONE, pos.y / ONE), tileToScreenY(pos.y / ONE))) return;
      const kind = classify(entity.components);
      if (kind !== null && isSelfContainedKind(kind, 'DeliveryFlag' in entity.components)) emit(entity, true);
    };
    for (const id of touched.ids) emitTouched(id);
    for (const id of withheld) if (!touched.ids.has(id)) emitTouched(id);
    // A subject the queries above passed over, off the view or in no feed.
    for (const ref of subjects) {
      if (collected.has(ref)) continue;
      const subject = entityById(snapshot, ref);
      if (subject !== undefined) emit(subject, false);
    }
    if (viewMoved) {
      // A subject the loop above already emitted is skipped.
      emitExposedStatics(snapshot, viewport, previous, memo, (entity) => {
        const id = entity.id;
        if (!touched.ids.has(id) && !withheld.has(id) && !collected.has(id)) emit(entity, true);
      });
    }
    if (ghosts !== undefined) pushGhostItems(list, ghosts, viewport, elevation, liveVehicles, playerColourOf);
    const emittedItems = list.finish();
    const fresh: SpriteDrawItem[] = [];
    let others: SpriteDrawItem[] = [];
    for (const item of emittedItems) (inRun(item) ? fresh : others).push(item);
    if (keptOthers !== undefined) {
      // The depth order keeps the ranks of the last full sort; a pan's few new items sort apart.
      others.sort(drawOrder);
      others = mergeSorted(keptOthers, others);
      incremental.anchors.compact(others);
    } else if (order !== undefined) order.sort(others);
    else others.sort(drawOrder);
    incremental.others = others;
    fresh.sort(drawOrder);
    const left: number[] = [];
    const dropped = withheld.size === 0 ? touched.ids : new Set([...touched.ids, ...withheld]);
    const staticKept = spliceStatics(incremental, fresh, dropped, viewMoved ? viewport : undefined, left);
    const { statics } = incremental;
    keptFlags = new Uint8Array(statics.length + others.length);
    items = mergeSorted(statics, others, { leftKept: staticKept, kept: keptFlags });
    // An item the view no longer shows releases its hold too, so the pool detaches its sprite.
    const released = new Set(touched.ids);
    for (const id of withheld) released.add(id);
    for (const id of left) released.add(id);
    releasedStatics = released;
    const positioned: LiveRefs = {
      has: (ref) => collected.has(ref) || (isPositioned(snapshot, ref) && staticRefs?.has(ref) !== true),
    };
    liveRefs = ghosts === undefined ? positioned : { has: (ref) => positioned.has(ref) || ghosts.has(ref) };
    incremental.spliced = true;
  } else {
    anchors?.reset();
    const emitted = emitEntities(snapshot, opts, collected, emit);
    if (ghosts !== undefined) pushGhostItems(list, ghosts, viewport, elevation, liveVehicles, playerColourOf);
    liveRefs = ghosts === undefined ? emitted : { has: (ref) => emitted.has(ref) || ghosts.has(ref) };
    items = list.finish();
    // `depth` carries the feet anchor plus the per-kind paint bias; id breaks a remaining exact tie.
    if (order !== undefined) order.sort(items);
    else items.sort(drawOrder);
    if (incremental !== undefined) {
      incremental.statics = inputs === null ? [] : items.filter(inRun);
      incremental.staticRefs.clear();
      for (const item of incremental.statics) incremental.staticRefs.add(item.ref);
      incremental.others = inputs === null ? [] : items.filter((item) => !inRun(item));
      incremental.spliced = false;
    }
  }
  if (incremental !== undefined) {
    incremental.inputs = inputs;
    incremental.touched = touched ?? null;
    incremental.othersSnapshot = inputs === null ? null : snapshot;
    touched?.ids.clear();
  }
  return keptFlags === undefined || releasedStatics === undefined
    ? { items, liveRefs }
    : { items, liveRefs, kept: keptFlags, releasedStatics };
}

/**
 * The last build's other items whose cull anchors `view` still shows, minus the fog ghosts, which every
 * build draws afresh. The extra items' synthetic refs answer live only while collected.
 */
function keepShownOthers(
  incremental: IncrementalScene,
  view: Viewport,
  collected: Set<number>,
): SpriteDrawItem[] {
  const kept: SpriteDrawItem[] = [];
  for (const item of incremental.others) {
    if (item.ghost === true || !incremental.anchors.shownIn(item, view)) continue;
    kept.push(item);
    if (item.ref < 0) collected.add(item.ref);
  }
  return kept;
}

/**
 * Hand `emit` each self-contained entity whose anchor the last build's `previous` box did not show but
 * `view` may: one position query per exposed strip, so a pan pays for the ground it uncovers.
 */
function emitExposedStatics(
  snapshot: WorldSnapshot,
  view: Viewport,
  previous: Viewport,
  memo: SceneItemMemo | undefined,
  emit: (entity: EntitySnapshot) => void,
): void {
  const seen = new Set<number>();
  for (const box of exposedBoxes(view, previous)) {
    const count = collectPositioned(snapshot, anchorTileBox(box), exposedCandidates);
    for (let i = 0; i < count; i++) {
      const entity = exposedCandidates[i];
      if (entity === undefined || seen.has(entity.id)) continue;
      seen.add(entity.id);
      const known = memo?.get(entity);
      const kind = known?.kind ?? classify(entity.components);
      if (kind === null || !isSelfContainedKind(kind, 'DeliveryFlag' in entity.components)) continue;
      // A self-contained kind draws on its own Position, the anchor its cull reads.
      let x = known?.screen.x;
      let y = known?.screen.y;
      if (x === undefined || y === undefined) {
        const pos = readPosition(entity.components, snapshot.tick);
        if (pos === null) continue;
        x = tileToScreenX(pos.x / ONE, pos.y / ONE);
        y = tileToScreenY(pos.y / ONE);
      }
      if (!isVisible(previous, x, y)) emit(entity);
    }
  }
  exposedCandidates.length = 0;
}

/** Offset a choreographed worker from its house's anchor and give it the pose its program calls for. The
 *  program is the authority on the load, overriding what the settler walked in holding. */
function applyInHousePose(item: MutableSpriteDrawItem, pose: InHousePose, outdoors: boolean): void {
  item.inHouse = true;
  if (outdoors) item.outdoors = true;
  item.x += pose.dx;
  item.y += pose.dy;
  item.carrying = pose.goodType !== UNLOADED_GOOD_TYPE;
  if (pose.goodType !== UNLOADED_GOOD_TYPE) item.carryGood = pose.goodType;
  else unsetDrawField(item, 'carryGood');
  if (pose.clip !== undefined) item.craftClip = pose.clip;
}

/** The vehicle a rider without a `Position` sits in, or null for anyone standing on the map. */
function aboardVehicleOf(
  snapshot: WorldSnapshot,
  components: Readonly<Record<string, unknown>>,
): EntitySnapshot | null {
  if ('Position' in components) return null;
  const rider = components.Rider as { vehicle?: unknown } | undefined;
  return typeof rider?.vehicle === 'number' ? (entityById(snapshot, rider.vehicle) ?? null) : null;
}
